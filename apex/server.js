// server.ts
import express from "express";

// serverSync.ts
import fs from "fs";
import path from "path";
var KINDS = ["workspace", "image", "chat", "chartchats"];
function parseUrl(url) {
  if (/^sqlite:/i.test(url)) return { dialect: "sqlite", conn: url.replace(/^sqlite:(\/\/)?/i, "") || ":memory:" };
  if (/^postgres(ql)?:/i.test(url)) return { dialect: "postgres", conn: { connectionString: url } };
  if (/^mysql:/i.test(url)) return { dialect: "mysql", conn: url };
  throw new Error("DATABASE_URL must start with postgres://, mysql:// or sqlite:");
}
function readConfig() {
  const url = process.env.DATABASE_URL?.trim();
  if (url && !/^MY_|^YOUR_/i.test(url)) return parseUrl(url);
  const host = process.env.DB_HOST?.trim();
  const socket = (process.env.DB_SOCKET || process.env.INSTANCE_UNIX_SOCKET || "").trim();
  const user = process.env.DB_USER?.trim();
  const database = process.env.DB_NAME?.trim();
  if (!(host || socket) || !user || !database) return null;
  const dialect = /mysql/i.test(process.env.DB_TYPE || "") ? "mysql" : "postgres";
  const password = process.env.DB_PASSWORD ?? "";
  if (dialect === "mysql") {
    return { dialect, conn: socket ? { socketPath: socket, user, password, database } : { host, port: Number(process.env.DB_PORT || 3306), user, password, database } };
  }
  return { dialect, conn: { host: socket || host, port: socket ? void 0 : Number(process.env.DB_PORT || 5432), user, password, database } };
}
var dbPromise = null;
var dbError = "";
async function connect() {
  const cfg = readConfig();
  if (!cfg) return null;
  const longText = cfg.dialect === "mysql" ? "LONGTEXT" : "TEXT";
  let db;
  if (cfg.dialect === "sqlite") {
    const { DatabaseSync } = await import("node:sqlite");
    if (cfg.conn !== ":memory:") fs.mkdirSync(path.dirname(path.resolve(cfg.conn)), { recursive: true });
    const sql = new DatabaseSync(cfg.conn);
    db = {
      dialect: "sqlite",
      all: async (q, p = []) => sql.prepare(q).all(...p),
      run: async (q, p = []) => {
        sql.prepare(q).run(...p);
      }
    };
  } else if (cfg.dialect === "postgres") {
    const pg = await import("pg");
    const Pool = pg.Pool || pg.default?.Pool;
    const pool = new Pool({ ...cfg.conn, max: 4, connectionTimeoutMillis: 1e4 });
    const num2 = (s) => {
      let i = 0;
      return s.replace(/\?/g, () => `$${++i}`);
    };
    db = {
      dialect: "postgres",
      all: async (q, p = []) => (await pool.query(num2(q), p)).rows,
      run: async (q, p = []) => {
        await pool.query(num2(q), p);
      }
    };
  } else {
    const mysql = await import("mysql2/promise");
    const create = mysql.createPool || mysql.default?.createPool;
    const pool = create(typeof cfg.conn === "string" ? cfg.conn : { ...cfg.conn, connectionLimit: 4, connectTimeout: 1e4 });
    db = {
      dialect: "mysql",
      all: async (q, p = []) => (await pool.query(q, p))[0],
      run: async (q, p = []) => {
        await pool.query(q, p);
      }
    };
  }
  await db.run(
    `CREATE TABLE IF NOT EXISTS app_store (
       user_id VARCHAR(190) NOT NULL,
       kind VARCHAR(40) NOT NULL,
       k VARCHAR(190) NOT NULL,
       value ${longText} NOT NULL,
       updated_at BIGINT NOT NULL,
       PRIMARY KEY (user_id, kind, k)
     )`
  );
  return db;
}
function getDb() {
  if (!dbPromise) {
    dbPromise = connect().catch((e) => {
      dbError = e?.message || String(e);
      console.error("[sync] database connection failed:", dbError);
      dbPromise = null;
      return null;
    });
  }
  return dbPromise;
}
async function putItem(db, user, kind, k, value, updatedAt) {
  if (db.dialect === "mysql") {
    await db.run(
      `INSERT INTO app_store (user_id, kind, k, value, updated_at) VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE value = IF(updated_at <= VALUES(updated_at), VALUES(value), value),
                               updated_at = IF(updated_at <= VALUES(updated_at), VALUES(updated_at), updated_at)`,
      [user, kind, k, value, updatedAt]
    );
  } else {
    await db.run(
      `INSERT INTO app_store (user_id, kind, k, value, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (user_id, kind, k) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
       WHERE app_store.updated_at <= excluded.updated_at`,
      [user, kind, k, value, updatedAt]
    );
  }
  const row = (await db.all("SELECT updated_at FROM app_store WHERE user_id = ? AND kind = ? AND k = ?", [user, kind, k]))[0];
  return { stored: Number(row?.updated_at ?? updatedAt) };
}
function firebaseWebConfig() {
  try {
    if (process.env.FIREBASE_WEB_CONFIG) return JSON.parse(process.env.FIREBASE_WEB_CONFIG);
    const f = path.resolve(process.cwd(), "firebase-applet-config.json");
    if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, "utf8"));
  } catch {
  }
  return null;
}
var ownerEmail = () => (process.env.OWNER_EMAIL || "").trim().toLowerCase();
var jwks = null;
async function verifyOwner(token) {
  const { createRemoteJWKSet, jwtVerify } = await import("jose");
  const projectId = process.env.FIREBASE_PROJECT_ID?.trim() || firebaseWebConfig()?.projectId;
  if (!projectId) throw new Error("FIREBASE_PROJECT_ID is not set");
  jwks ??= createRemoteJWKSet(new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"));
  const { payload } = await jwtVerify(token, jwks, { issuer: `https://securetoken.google.com/${projectId}`, audience: projectId });
  const email = String(payload.email || "").toLowerCase();
  if (!email || payload.email_verified === false) throw new Error("email not verified");
  return email;
}
async function auth(req, res, next) {
  const owner = ownerEmail();
  if (!owner) {
    res.locals.user = "owner";
    return next();
  }
  const m = /^Bearer (.+)$/.exec(req.headers.authorization || "");
  if (!m) return res.status(401).json({ error: "sign-in required" });
  try {
    const email = await verifyOwner(m[1]);
    if (email !== owner) return res.status(403).json({ error: "this account is not allowed" });
    res.locals.user = email;
    next();
  } catch (e) {
    res.status(401).json({ error: `sign-in not accepted: ${e?.message || e}` });
  }
}
var okKind = (v) => typeof v === "string" && KINDS.includes(v);
var okKey = (v) => typeof v === "string" && v.length > 0 && v.length <= 180;
function mountSync(app2) {
  const needDb = async (res) => {
    const db = await getDb();
    if (!db) res.status(503).json({ error: dbError ? `database unavailable: ${dbError}` : "database not configured" });
    return db;
  };
  app2.get("/api/sync/status", async (_req, res) => {
    const cfg = readConfig();
    const db = cfg ? await getDb() : null;
    res.json({
      enabled: !!db,
      configured: !!cfg,
      dialect: cfg?.dialect ?? null,
      error: cfg && !db ? dbError || "connecting" : "",
      protected: !!ownerEmail(),
      hasFirebase: !!firebaseWebConfig()
    });
  });
  app2.get("/api/sync/config", (_req, res) => res.json({ firebase: firebaseWebConfig() }));
  app2.get("/api/sync/list", auth, async (req, res) => {
    const db = await needDb(res);
    if (!db) return;
    if (!okKind(req.query.kind)) return res.status(400).json({ error: "bad kind" });
    const rows = await db.all("SELECT k, updated_at FROM app_store WHERE user_id = ? AND kind = ? ORDER BY updated_at DESC", [res.locals.user, req.query.kind]);
    res.json(rows.map((r) => ({ k: r.k, updatedAt: Number(r.updated_at) })));
  });
  app2.get("/api/sync/item", auth, async (req, res) => {
    const db = await needDb(res);
    if (!db) return;
    if (!okKind(req.query.kind) || !okKey(req.query.k)) return res.status(400).json({ error: "bad request" });
    const row = (await db.all("SELECT value, updated_at FROM app_store WHERE user_id = ? AND kind = ? AND k = ?", [res.locals.user, req.query.kind, req.query.k]))[0];
    if (!row) return res.status(404).json({ error: "not found" });
    res.json({ value: row.value, updatedAt: Number(row.updated_at) });
  });
  app2.put("/api/sync/item", auth, async (req, res) => {
    const db = await needDb(res);
    if (!db) return;
    const { kind, k, value, updatedAt } = req.body || {};
    if (!okKind(kind) || !okKey(k) || typeof value !== "string" || !Number.isFinite(updatedAt)) return res.status(400).json({ error: "bad request" });
    try {
      const r = await putItem(db, res.locals.user, kind, k, value, Math.floor(updatedAt));
      res.json({ ok: true, applied: r.stored === Math.floor(updatedAt), updatedAt: r.stored });
    } catch (e) {
      res.status(500).json({ error: e?.message || String(e) });
    }
  });
  app2.delete("/api/sync/item", auth, async (req, res) => {
    const db = await needDb(res);
    if (!db) return;
    if (!okKind(req.query.kind) || !okKey(req.query.k)) return res.status(400).json({ error: "bad request" });
    await db.run("DELETE FROM app_store WHERE user_id = ? AND kind = ? AND k = ?", [res.locals.user, req.query.kind, req.query.k]);
    res.json({ ok: true });
  });
}

// server.ts
import path3 from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import { GoogleGenAI } from "@google/genai";

// src/utils/youtube.ts
var ID = /^[\w-]{11}$/;
function parseYouTubeId(input) {
  const s = (input || "").trim();
  if (ID.test(s)) return s;
  let u;
  try {
    u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^(www|m|music)\./i, "").toLowerCase();
  let id = null;
  if (host === "youtu.be") id = u.pathname.split("/")[1] || null;
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    if (u.pathname === "/watch") id = u.searchParams.get("v");
    else {
      const m = /^\/(?:shorts|embed|live|v)\/([\w-]{11})/.exec(u.pathname);
      id = m ? m[1] : null;
    }
  }
  return id && ID.test(id) ? id : null;
}
var youTubeWatchUrl = (id) => `https://www.youtube.com/watch?v=${id}`;
var youTubeThumb = (id) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
var MAX_NATIVE_VIDEO_SECONDS = 45 * 60;

// server/youtube.ts
var MAX_TRANSCRIPT_CHARS = 45e3;
var UA_WEB = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
var ANDROID_VER = "20.10.38";
var decodeEntities = (s) => s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
function parseJson3(body) {
  const j = JSON.parse(body);
  const cues = [];
  for (const ev of j.events || []) {
    if (!ev.segs) continue;
    const text = ev.segs.map((s) => s.utf8 || "").join("").replace(/\s*\n\s*/g, " ").trim();
    if (text) cues.push({ start: (ev.tStartMs || 0) / 1e3, text });
  }
  return cues;
}
function parseXml(body) {
  const cues = [];
  const re = /<(?:text|p)\b([^>]*)>([\s\S]*?)<\/(?:text|p)>/g;
  let m;
  while (m = re.exec(body)) {
    const attrs = m[1];
    const startAttr = /\bstart="([\d.]+)"/.exec(attrs);
    const tAttr = /\bt="(\d+)"/.exec(attrs);
    const start2 = startAttr ? Number(startAttr[1]) : tAttr ? Number(tAttr[1]) / 1e3 : 0;
    const text = decodeEntities(decodeEntities(m[2].replace(/<[^>]+>/g, ""))).replace(/\s+/g, " ").trim();
    if (text) cues.push({ start: start2, text });
  }
  return cues;
}
var stamp = (sec) => {
  const s = Math.floor(sec);
  const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), r = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
};
function formatTranscript(cues, span = 25) {
  const out = [];
  let cur = "";
  let curStart = 0;
  for (const c of cues) {
    if (!cur) {
      curStart = c.start;
      cur = c.text;
      continue;
    }
    if (c.start - curStart >= span) {
      out.push(`[${stamp(curStart)}] ${cur}`);
      curStart = c.start;
      cur = c.text;
    } else cur += ` ${c.text}`;
  }
  if (cur) out.push(`[${stamp(curStart)}] ${cur}`);
  return out.join("\n");
}
function pickTrack(tracks) {
  const isEn = (t) => /^en/i.test(t.languageCode || "");
  const manual = (t) => t.kind !== "asr";
  return tracks.find((t) => isEn(t) && manual(t)) || tracks.find(isEn) || tracks.find(manual) || tracks[0];
}
var readPlayer = (j) => ({
  tracks: j?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [],
  title: j?.videoDetails?.title,
  author: j?.videoDetails?.author,
  durationSec: j?.videoDetails?.lengthSeconds ? Number(j.videoDetails.lengthSeconds) : void 0,
  status: j?.playabilityStatus?.status,
  reason: j?.playabilityStatus?.reason
});
async function playerViaInnertube(id, f) {
  const r = await f("https://www.youtube.com/youtubei/v1/player?prettyPrint=false", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "User-Agent": `com.google.android.youtube/${ANDROID_VER} (Linux; U; Android 14) gzip`,
      "X-YouTube-Client-Name": "3",
      "X-YouTube-Client-Version": ANDROID_VER
    },
    body: JSON.stringify({
      context: { client: { clientName: "ANDROID", clientVersion: ANDROID_VER, androidSdkVersion: 34, hl: "en", gl: "US" } },
      videoId: id,
      contentCheckOk: true,
      racyCheckOk: true
    })
  });
  if (!r.ok) throw new Error(`player ${r.status}`);
  return readPlayer(await r.json());
}
async function playerViaWatchPage(id, f) {
  const r = await f(`${youTubeWatchUrl(id)}&hl=en`, { headers: { "User-Agent": UA_WEB, "Accept-Language": "en-US,en;q=0.9", Cookie: "CONSENT=YES+1; SOCS=CAI" } });
  if (!r.ok) throw new Error(`watch page ${r.status}`);
  const html = await r.text();
  const m = /ytInitialPlayerResponse\s*=\s*(\{[\s\S]+?\})\s*;\s*(?:var\s|<\/script>)/.exec(html);
  if (!m) throw new Error("player data not found on the watch page");
  return readPlayer(JSON.parse(m[1]));
}
async function downloadTrack(t, f) {
  const base = t.baseUrl.replace(/&fmt=\w+/, "");
  for (const url of [`${base}&fmt=json3`, base]) {
    const r = await f(url, { headers: { "User-Agent": UA_WEB, "Accept-Language": "en-US,en;q=0.9" } });
    if (!r.ok) continue;
    const body = await r.text();
    if (!body.trim()) continue;
    try {
      const cues = body.trimStart().startsWith("{") ? parseJson3(body) : parseXml(body);
      if (cues.length) return cues;
    } catch {
    }
  }
  throw new Error("the caption track was empty or could not be downloaded");
}
async function oEmbed(id, f) {
  const r = await f(`https://www.youtube.com/oembed?url=${encodeURIComponent(youTubeWatchUrl(id))}&format=json`, { headers: { "User-Agent": UA_WEB } });
  if (r.status === 401 || r.status === 403 || r.status === 404) return { missing: true };
  if (!r.ok) throw new Error(`oEmbed ${r.status}`);
  const j = await r.json();
  return { missing: false, title: String(j.title || ""), author: String(j.author_name || "") };
}
async function fetchYouTubeInfo(input, f = fetch) {
  const id = parseYouTubeId(input);
  if (!id) throw new Error("That does not look like a YouTube link.");
  const info = { id, url: youTubeWatchUrl(id), title: "YouTube video", author: "", thumb: youTubeThumb(id) };
  const meta = await oEmbed(id, f);
  if (meta.missing) throw new Error("YouTube says this video is private, removed or not embeddable, so it cannot be read.");
  info.title = meta.title || info.title;
  info.author = meta.author;
  let player;
  const errs = [];
  for (const get of [playerViaInnertube, playerViaWatchPage]) {
    try {
      const p = await get(id, f);
      player ||= p;
      if (p.durationSec) info.durationSec ??= p.durationSec;
      if (p.tracks.length) {
        player = p;
        break;
      }
    } catch (e) {
      errs.push(e?.message || String(e));
    }
  }
  if (!player) {
    info.transcriptError = `Could not reach YouTube for captions (${errs.join("; ")}).`;
    return info;
  }
  info.durationSec = player.durationSec ?? info.durationSec;
  const track = pickTrack(player.tracks);
  if (!track) {
    info.transcriptError = player.status && player.status !== "OK" ? `YouTube returned "${player.reason || player.status}".` : "This video has no captions.";
    return info;
  }
  try {
    let text = formatTranscript(await downloadTrack(track, f));
    if (text.length > MAX_TRANSCRIPT_CHARS) {
      text = text.slice(0, MAX_TRANSCRIPT_CHARS);
      info.truncated = true;
    }
    info.transcript = text;
    info.transcriptLang = track.languageCode;
    info.transcriptAuto = track.kind === "asr";
  } catch (e) {
    info.transcriptError = e?.message || String(e);
  }
  return info;
}

// server/videoFrames.ts
import { spawn } from "node:child_process";
import { chmod, mkdtemp, readdir, readFile, rm, stat, writeFile, mkdir } from "node:fs/promises";
import os from "node:os";
import path2 from "node:path";
var DEFAULT_FRAMES = 18;
var MAX_FRAMES = 30;
var MAX_VIDEO_SECONDS = 2 * 60 * 60;
var DOWNLOAD_TIMEOUT_MS = 12e4;
var EXTRACT_TIMEOUT_MS = 9e4;
function run(cmd, args, opts) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { env: opts.env ?? process.env, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "", stderr = "";
    const cap = (s, add) => (s + add).slice(-4e5);
    p.stdout.on("data", (d) => {
      stdout = cap(stdout, d.toString());
    });
    p.stderr.on("data", (d) => {
      stderr = cap(stderr, d.toString());
    });
    const timer = setTimeout(() => {
      p.kill("SIGKILL");
      reject(new Error(`${path2.basename(cmd)} took longer than ${Math.round(opts.timeoutMs / 1e3)}s and was stopped.`));
    }, opts.timeoutMs);
    const onAbort = () => {
      p.kill("SIGKILL");
      reject(new Error("Cancelled."));
    };
    opts.signal?.addEventListener("abort", onAbort, { once: true });
    p.on("error", (e) => {
      clearTimeout(timer);
      reject(e?.code === "ENOENT" ? new Error(`${cmd} is not installed.`) : e);
    });
    p.on("close", (code) => {
      clearTimeout(timer);
      opts.signal?.removeEventListener("abort", onAbort);
      resolve({ code, stdout, stderr });
    });
  });
}
var ffmpegPath;
function getFfmpeg() {
  return ffmpegPath ||= (async () => {
    if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH;
    try {
      const mod = "ffmpeg-static";
      const p = (await import(
        /* @vite-ignore */
        mod
      )).default;
      if (p) {
        await stat(p);
        return p;
      }
    } catch {
    }
    return "ffmpeg";
  })();
}
var YTDLP_ASSET = {
  "linux:x64": "yt-dlp_linux",
  "linux:arm64": "yt-dlp_linux_aarch64",
  "darwin:x64": "yt-dlp_macos",
  "darwin:arm64": "yt-dlp_macos",
  "win32:x64": "yt-dlp.exe"
};
var ytdlpPath;
function getYtDlp() {
  return ytdlpPath ||= (async () => {
    if (process.env.YTDLP_PATH) return process.env.YTDLP_PATH;
    try {
      if ((await run("yt-dlp", ["--version"], { timeoutMs: 1e4 })).code === 0) return "yt-dlp";
    } catch {
    }
    const asset = YTDLP_ASSET[`${process.platform}:${process.arch}`];
    if (!asset) throw new Error("yt-dlp is not installed and there is no download for this system. Install it or set YTDLP_PATH.");
    const dir = path2.join(os.tmpdir(), "apexchart-bin");
    const file = path2.join(dir, asset);
    try {
      await stat(file);
      return file;
    } catch {
    }
    await mkdir(dir, { recursive: true });
    const r = await fetch(`https://github.com/yt-dlp/yt-dlp/releases/latest/download/${asset}`);
    if (!r.ok) throw new Error(`Could not download yt-dlp (${r.status}). Install it or set YTDLP_PATH.`);
    await writeFile(file, Buffer.from(await r.arrayBuffer()));
    await chmod(file, 493);
    return file;
  })().catch((e) => {
    ytdlpPath = void 0;
    throw e;
  });
}
function friendlyYtDlpError(stderr) {
  const line = stderr.split("\n").map((l) => l.trim()).filter((l) => /^ERROR/i.test(l)).pop() || stderr.trim().split("\n").pop() || "unknown error";
  if (/sign in to confirm|not a bot|cookies/i.test(line)) {
    return "YouTube is blocking this server (it does that to many cloud IPs). Add a YTDLP_COOKIES secret (a cookies.txt export from a logged-in browser) or a YTDLP_PROXY, or use a Gemini model, which watches the video on Google's side.";
  }
  if (/private|unavailable|removed|members-only|age/i.test(line)) return `YouTube will not let the server download this video (${line.replace(/^ERROR:\s*/i, "").slice(0, 160)}).`;
  if (/does not pass filter|duration/i.test(line)) return `This video is longer than ${MAX_VIDEO_SECONDS / 3600} hours, which is too long to take frames from.`;
  return `Download failed: ${line.replace(/^ERROR:\s*/i, "").slice(0, 200)}`;
}
async function download(id, dir, signal) {
  const bin = await getYtDlp();
  const args = [
    "--no-playlist",
    "--no-warnings",
    "--no-progress",
    "--socket-timeout",
    "20",
    "--retries",
    "2",
    "--match-filter",
    `duration<=${MAX_VIDEO_SECONDS}`,
    "--max-filesize",
    "500M",
    "-f",
    "bv*[height<=720][ext=mp4]/bv*[height<=720]/b[height<=720]/worst",
    // video only is enough, and much smaller
    "--ffmpeg-location",
    await getFfmpeg(),
    "-o",
    path2.join(dir, "video.%(ext)s")
  ];
  if (process.env.YTDLP_PROXY) args.push("--proxy", process.env.YTDLP_PROXY);
  if (process.env.YTDLP_COOKIES?.trim()) {
    const c = path2.join(dir, "cookies.txt");
    await writeFile(c, process.env.YTDLP_COOKIES, { mode: 384 });
    args.push("--cookies", c);
  }
  args.push(youTubeWatchUrl(id));
  const r = await run(bin, args, { timeoutMs: DOWNLOAD_TIMEOUT_MS, signal });
  const file = (await readdir(dir)).find((f) => f.startsWith("video.") && !f.endsWith(".part"));
  if (r.code !== 0 || !file) {
    if (r.code === 0 && !file) throw new Error(`This video is longer than ${MAX_VIDEO_SECONDS / 3600} hours, which is too long to take frames from.`);
    throw new Error(friendlyYtDlpError(r.stderr));
  }
  return path2.join(dir, file);
}
async function probeDuration(file, signal) {
  const r = await run(await getFfmpeg(), ["-hide_banner", "-i", file], { timeoutMs: 2e4, signal });
  const m = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(r.stderr);
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : void 0;
}
function thin(items, n, time = (x) => x) {
  const out = items.slice();
  while (out.length > Math.max(n, 2)) {
    let best = 1, bestSpan = Infinity;
    for (let i = 1; i < out.length - 1; i++) {
      const span = time(out[i + 1]) - time(out[i - 1]);
      if (span < bestSpan) {
        bestSpan = span;
        best = i;
      }
    }
    out.splice(best, 1);
  }
  return out.length > n ? out.slice(0, Math.max(n, 1)) : out;
}
async function extractFramesFromFile(file, opts = {}) {
  const maxFrames = Math.min(Math.max(opts.maxFrames || DEFAULT_FRAMES, 4), MAX_FRAMES);
  const width = Math.min(Math.max(opts.width || 1024, 480), 1600);
  const durationSec = await probeDuration(file, opts.signal);
  const maxGap = durationSec ? Math.max(4, Math.ceil(durationSec / maxFrames)) : 20;
  const minGap = Math.max(1, Math.round(maxGap / 4 * 10) / 10);
  const dir = await mkdtemp(path2.join(os.tmpdir(), "apex-frames-"));
  try {
    const sel = `select='isnan(prev_selected_t)+gte(t-prev_selected_t\\,${maxGap})+gt(scene\\,0.08)*gte(t-prev_selected_t\\,${minGap})'`;
    const r = await run(await getFfmpeg(), [
      "-hide_banner",
      "-nostdin",
      "-i",
      file,
      "-an",
      "-sn",
      "-vf",
      `${sel},showinfo,scale=${width}:-2:flags=bilinear`,
      "-fps_mode",
      "vfr",
      "-q:v",
      "4",
      "-frames:v",
      "150",
      path2.join(dir, "f_%04d.jpg")
    ], { timeoutMs: EXTRACT_TIMEOUT_MS, signal: opts.signal });
    const files = (await readdir(dir)).filter((f) => f.endsWith(".jpg")).sort();
    if (!files.length) throw new Error(`ffmpeg could not read frames from this video${r.code ? ` (exit ${r.code})` : ""}.`);
    const times = [...r.stderr.matchAll(/Parsed_showinfo[^\n]*pts_time:\s*([\d.]+)/g)].map((m) => Number(m[1]));
    const all = files.map((f, i) => ({ f, t: Number.isFinite(times[i]) ? times[i] : i * (durationSec || 0) / files.length }));
    const kept = thin(all, maxFrames, (x) => x.t);
    const frames = [];
    for (const k of kept) frames.push({ t: Math.round(k.t * 10) / 10, image: `data:image/jpeg;base64,${(await readFile(path2.join(dir, k.f))).toString("base64")}` });
    return { frames, durationSec };
  } finally {
    rm(dir, { recursive: true, force: true }).catch(() => {
    });
  }
}
var active = 0;
var MAX_ACTIVE = 2;
async function fetchYouTubeFrames(input, opts = {}) {
  const id = parseYouTubeId(input);
  if (!id) throw new Error("That does not look like a YouTube link.");
  if (active >= MAX_ACTIVE) throw new Error("The server is already capturing other videos. Try again in a minute.");
  active++;
  const dir = await mkdtemp(path2.join(os.tmpdir(), "apex-video-"));
  try {
    const file = await download(id, dir, opts.signal);
    const { frames, durationSec } = await extractFramesFromFile(file, opts);
    return { id, durationSec, frames };
  } finally {
    active--;
    rm(dir, { recursive: true, force: true }).catch(() => {
    });
  }
}

// server/dukascopy.ts
import { getHistoricalRates } from "dukascopy-node";

// src/utils/dukascopyMap.ts
var FIXED = {
  // Deriv stock indices
  OTC_NDX: "usatechidxusd",
  // US Tech 100 (NQ / USTEC)
  OTC_SPC: "usa500idxusd",
  // US 500
  OTC_DJI: "usa30idxusd",
  // Wall Street 30
  OTC_FTSE: "gbridxgbp",
  // UK 100
  OTC_GDAXI: "deuidxeur",
  // Germany 40
  OTC_N225: "jpnidxjpy",
  // Japan 225
  OTC_FCHI: "fraidxeur",
  // France 40
  OTC_AEX: "nldidxeur",
  // Netherlands 25
  OTC_IBEX35: "espidxeur",
  // Spain 35
  OTC_HSI: "hkgidxhkd",
  // Hong Kong 50
  OTC_AS51: "ausidxaud",
  // Australia 200
  OTC_SSMI: "cheidxchf",
  // Swiss 20
  // Deriv commodities that Dukascopy lists under another id
  frxBROUSD: "brentcmdusd",
  frxXPTUSD: "xptcmdusd",
  frxXPDUSD: "xpdcmdusd",
  frxWTIUSD: "lightcmdusd"
  // WTI crude (Dukascopy: Light Sweet Crude)
};
function toDukascopyInstrument(symbol) {
  const s = symbol.trim();
  if (FIXED[s]) return FIXED[s];
  const direct = /^DUKA:([A-Za-z0-9._-]+)$/.exec(s);
  if (direct) return direct[1].toLowerCase();
  if (/^frx[A-Z]{6}$/.test(s)) return s.slice(3).toLowerCase();
  if (/^[A-Z]{6}$/.test(s)) return s.toLowerCase();
  const crypto = /^([A-Z]{3,5})USDT$/.exec(s);
  if (crypto) return `${crypto[1].toLowerCase()}usd`;
  return null;
}

// server/dukascopy.ts
var TF_MAP = { "1m": "m1", "5m": "m5", "15m": "m15", "30m": "m30", "1h": "h1", "2h": "h1", "4h": "h4", "1d": "d1" };
var H2 = 2 * 36e5;
var MAX_SPAN_MS = 92 * 864e5;
function to2h(rows, cutoff) {
  const buckets = /* @__PURE__ */ new Map();
  for (const r of rows) {
    const b = Math.floor(r[0] / H2) * H2;
    const x = buckets.get(b);
    if (!x) buckets.set(b, [b, r[1], r[2], r[3], r[4], r[5]]);
    else {
      x[2] = Math.max(x[2], r[2]);
      x[3] = Math.min(x[3], r[3]);
      x[4] = r[4];
      x[5] += r[5];
    }
  }
  return [...buckets.values()].filter((x) => x[0] + H2 <= cutoff + 36e5).sort((a, b) => a[0] - b[0]);
}
async function dukascopyCandles(req, res) {
  try {
    const instrument = toDukascopyInstrument(String(req.query.symbol ?? ""));
    const timeframe = TF_MAP[String(req.query.tf ?? "")];
    const from = Number(req.query.from), to = Number(req.query.to);
    if (!instrument) return res.status(422).json({ error: "Dukascopy has no data for this market (Deriv's own synthetic indices exist only on Deriv)." });
    if (!timeframe) return res.status(400).json({ error: "Unsupported timeframe. Use 1m, 5m, 15m, 30m, 1h, 2h, 4h or 1d." });
    if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return res.status(400).json({ error: "Bad date range." });
    if (to - from > MAX_SPAN_MS) return res.status(400).json({ error: "Range too long: ask for at most 92 days per request." });
    const wants2h = String(req.query.tf) === "2h";
    const cutoff = Date.now() - 2 * 36e5;
    const reqFrom = wants2h ? Math.floor(from / H2) * H2 : from;
    const reqTo = wants2h ? Math.ceil(to / H2) * H2 : to;
    const rows = await getHistoricalRates({
      instrument,
      dates: { from: new Date(reqFrom), to: new Date(Math.min(reqTo, cutoff)) },
      timeframe,
      priceType: "bid",
      volumes: true,
      ignoreFlats: true,
      // skip weekends / holidays with no trades
      format: "json",
      useCache: false,
      retryCount: 3,
      pauseBetweenRetriesMs: 800
    });
    if (!Array.isArray(rows)) return res.status(502).json({ error: `Dukascopy returned an unexpected reply (${typeof rows}) for ${instrument} ${String(req.query.tf)}. Try again.` });
    let out = rows.map((r) => [r.timestamp, r.open, r.high, r.low, r.close, r.volume ?? 0]);
    if (wants2h) {
      out = to2h(out, cutoff);
    }
    res.json({ instrument, timeframe: wants2h ? "h2" : timeframe, count: out.length, rows: out });
  } catch (e) {
    res.status(502).json({ error: `Dukascopy download failed: ${e instanceof Error ? e.message : String(e)}` });
  }
}

// server/ctrader.ts
import WebSocket from "ws";
import { EventEmitter } from "node:events";
var OA = {
  HEARTBEAT: 51,
  APP_AUTH_REQ: 2100,
  ACCOUNT_AUTH_REQ: 2102,
  SYMBOLS_LIST_REQ: 2114,
  SYMBOL_BY_ID_REQ: 2116,
  SUBSCRIBE_SPOTS_REQ: 2127,
  UNSUBSCRIBE_SPOTS_REQ: 2129,
  SPOT_EVENT: 2131,
  GET_TRENDBARS_REQ: 2137,
  ERROR_RES: 2142,
  GET_ACCOUNTS_REQ: 2149
};
var PERIOD = { M1: 1, M3: 3, M5: 5, M15: 7, M30: 8, H1: 9, H4: 10, H12: 11, D1: 12, W1: 13, MN1: 14 };
var MIN = 6e4;
var HOUR = 60 * MIN;
var TF_PLAN = {
  "1m": { period: PERIOD.M1, baseMs: MIN, mult: 1 },
  "3m": { period: PERIOD.M3, baseMs: 3 * MIN, mult: 1 },
  "5m": { period: PERIOD.M5, baseMs: 5 * MIN, mult: 1 },
  "15m": { period: PERIOD.M15, baseMs: 15 * MIN, mult: 1 },
  "30m": { period: PERIOD.M30, baseMs: 30 * MIN, mult: 1 },
  "45m": { period: PERIOD.M15, baseMs: 15 * MIN, mult: 3 },
  "1h": { period: PERIOD.H1, baseMs: HOUR, mult: 1 },
  "2h": { period: PERIOD.H1, baseMs: HOUR, mult: 2 },
  "4h": { period: PERIOD.H4, baseMs: 4 * HOUR, mult: 1 },
  "6h": { period: PERIOD.H1, baseMs: HOUR, mult: 6 },
  "8h": { period: PERIOD.H1, baseMs: HOUR, mult: 8 },
  "12h": { period: PERIOD.H12, baseMs: 12 * HOUR, mult: 1 },
  "1d": { period: PERIOD.D1, baseMs: 24 * HOUR, mult: 1 },
  "1w": { period: PERIOD.W1, baseMs: 7 * 24 * HOUR, mult: 1 },
  "1M": { period: PERIOD.MN1, baseMs: 30 * 24 * HOUR, mult: 1 }
};
function groupCandles(bars, mult, baseMs) {
  if (mult <= 1) return bars;
  const span = baseMs * mult;
  const out = [];
  for (const b of bars) {
    const t = Math.floor(b.time / span) * span;
    const last = out[out.length - 1];
    if (last && last.time === t) {
      last.high = Math.max(last.high, b.high);
      last.low = Math.min(last.low, b.low);
      last.close = b.close;
      last.volume += b.volume;
    } else out.push({ ...b, time: t });
  }
  return out;
}
function decodeTrendbar(tb, digits) {
  const low = Number(tb.low ?? 0);
  const px = (v) => Number((v / 1e5).toFixed(digits));
  return {
    time: Number(tb.utcTimestampInMinutes) * MIN,
    open: px(low + Number(tb.deltaOpen ?? 0)),
    high: px(low + Number(tb.deltaHigh ?? 0)),
    low: px(low),
    close: px(low + Number(tb.deltaClose ?? 0)),
    volume: Number(tb.volume ?? 0),
    closed: true,
    isTickVolume: true
  };
}
var CTraderFeed = class extends EventEmitter {
  constructor(cfg) {
    super();
    this.cfg = cfg;
    this.state = "idle";
    this.error = "";
    this.ws = null;
    this.ready = null;
    this.pending = /* @__PURE__ */ new Map();
    this.seq = 0;
    this.hb = null;
    this.histChain = Promise.resolve();
    this.symbolList = null;
    this.digits = /* @__PURE__ */ new Map();
    this.watchers = /* @__PURE__ */ new Map();
    this.last = /* @__PURE__ */ new Map();
    this.retry = null;
    this.retryMs = 2e3;
  }
  get configured() {
    return !!(this.cfg.clientId && this.cfg.clientSecret && this.cfg.accessToken);
  }
  /** Connects and authorises once; later calls share the same connection. */
  ensure() {
    if (this.state === "ready" && this.ws?.readyState === WebSocket.OPEN) return Promise.resolve();
    if (this.ready) return this.ready;
    this.state = "connecting";
    this.ready = this.open().then(
      () => {
        this.state = "ready";
        this.error = "";
        this.retryMs = 2e3;
      },
      (e) => {
        this.state = "error";
        this.error = e?.message || String(e);
        this.ready = null;
        this.teardown();
        throw e;
      }
    );
    return this.ready;
  }
  open() {
    return new Promise((resolve, reject) => {
      const url = this.cfg.url || `wss://${this.cfg.live ? "live" : "demo"}.ctraderapi.com:5036`;
      const ws = new WebSocket(url);
      this.ws = ws;
      const fail = (e) => reject(e);
      ws.once("error", fail);
      ws.on("message", (raw) => this.onMessage(raw.toString()));
      ws.on("close", () => this.onClose());
      ws.once("open", async () => {
        ws.off("error", fail);
        ws.on("error", () => {
        });
        this.hb = setInterval(() => this.sendRaw({ payloadType: OA.HEARTBEAT, payload: {} }), 1e4);
        try {
          await this.request(OA.APP_AUTH_REQ, { clientId: this.cfg.clientId, clientSecret: this.cfg.clientSecret });
          let id = this.cfg.accountId;
          if (!id) {
            const res = await this.request(OA.GET_ACCOUNTS_REQ, { accessToken: this.cfg.accessToken });
            const list = res.ctidTraderAccount || [];
            const mine = list.filter((a) => this.cfg.brokerMatch.test(String(a.brokerTitleShort || a.brokerName || "")));
            const pick = mine.find((a) => !!a.isLive === this.cfg.live) || mine[0];
            if (!pick) {
              const seen = list.map((a) => `${a.brokerTitleShort || "?"}${a.isLive ? " (live)" : " (demo)"}`).join(", ");
              throw new Error(`No ${this.cfg.label} account is linked to this access token${seen ? `. It has: ${seen}` : ""}. Set the account id in the secrets.`);
            }
            id = Number(pick.ctidTraderAccountId);
            if (!!pick.isLive !== this.cfg.live) throw new Error(`The ${this.cfg.label} account found is a ${pick.isLive ? "live" : "demo"} account but the feed is set to ${this.cfg.live ? "live" : "demo"}.`);
          }
          this.accountId = id;
          await this.request(OA.ACCOUNT_AUTH_REQ, { ctidTraderAccountId: id, accessToken: this.cfg.accessToken });
          resolve();
        } catch (e) {
          reject(e instanceof Error ? e : new Error(String(e)));
        }
      });
    });
  }
  onClose() {
    const wasReady = this.state === "ready";
    this.teardown();
    this.state = "idle";
    for (const [, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(new Error("The broker connection closed."));
    }
    this.pending.clear();
    if (wasReady && this.watchers.size) this.scheduleReconnect();
  }
  teardown() {
    if (this.hb) clearInterval(this.hb);
    this.hb = null;
    const ws = this.ws;
    this.ws = null;
    this.ready = null;
    try {
      ws?.removeAllListeners();
      ws?.on("error", () => {
      });
      ws?.close();
    } catch {
    }
  }
  scheduleReconnect() {
    if (this.retry) return;
    this.retry = setTimeout(async () => {
      this.retry = null;
      try {
        await this.ensure();
        const ids = [...this.watchers.keys()];
        if (ids.length) await this.request(OA.SUBSCRIBE_SPOTS_REQ, { ctidTraderAccountId: this.accountId, symbolId: ids, subscribeToSpotTimestamp: true });
      } catch {
        this.retryMs = Math.min(this.retryMs * 2, 6e4);
        if (this.watchers.size) this.scheduleReconnect();
      }
    }, this.retryMs);
  }
  sendRaw(msg) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }
  onMessage(text) {
    let m;
    try {
      m = JSON.parse(text);
    } catch {
      return;
    }
    const type = Number(m.payloadType);
    const payload = m.payload || {};
    if (type === OA.SPOT_EVENT) {
      this.onSpot(payload);
      return;
    }
    const id = m.clientMsgId;
    const p = id ? this.pending.get(id) : void 0;
    if (!p || !id) return;
    this.pending.delete(id);
    clearTimeout(p.timer);
    if (type === OA.ERROR_RES) p.reject(new Error(`${payload.errorCode || "ERROR"}${payload.description ? `: ${payload.description}` : ""}`));
    else p.resolve(payload);
  }
  onSpot(p) {
    const sid = Number(p.symbolId);
    const set = this.watchers.get(sid);
    if (!set) return;
    const d = this.digits.get(sid) ?? 5;
    const prev = this.last.get(sid) || {};
    const bid = p.bid != null ? Number((Number(p.bid) / 1e5).toFixed(d)) : prev.bid;
    const ask = p.ask != null ? Number((Number(p.ask) / 1e5).toFixed(d)) : prev.ask;
    this.last.set(sid, { bid, ask });
    const tick = { t: p.timestamp ? Number(p.timestamp) : Date.now(), bid, ask };
    for (const fn of set) fn(tick);
  }
  request(payloadType, payload, timeoutMs = 15e3) {
    return new Promise((resolve, reject) => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        reject(new Error("Not connected to the broker."));
        return;
      }
      const clientMsgId = `m${++this.seq}`;
      const timer = setTimeout(() => {
        this.pending.delete(clientMsgId);
        reject(new Error("The broker did not answer in time."));
      }, timeoutMs);
      this.pending.set(clientMsgId, { resolve, reject, timer });
      this.ws.send(JSON.stringify({ clientMsgId, payloadType, payload }));
    });
  }
  /** Historical requests: at most 5 per second per connection, so they go one after another. */
  historical(fn) {
    const run2 = this.histChain.then(fn, fn);
    this.histChain = run2.then(() => new Promise((r) => setTimeout(r, 230)), () => new Promise((r) => setTimeout(r, 230)));
    return run2;
  }
  async symbols() {
    await this.ensure();
    if (this.symbolList) return this.symbolList;
    const res = await this.request(OA.SYMBOLS_LIST_REQ, { ctidTraderAccountId: this.accountId });
    const list = (res.symbol || []).map((s) => ({ id: Number(s.symbolId), name: String(s.symbolName), description: String(s.description || ""), enabled: s.enabled !== false })).filter((s) => s.enabled);
    this.symbolList = list;
    return list;
  }
  async meta(name) {
    const list = await this.symbols();
    const q = name.toUpperCase();
    const s = list.find((x) => x.name.toUpperCase() === q);
    if (!s) throw new Error(`${this.cfg.label} has no symbol named ${name}.`);
    if (!this.digits.has(s.id)) {
      const res = await this.request(OA.SYMBOL_BY_ID_REQ, { ctidTraderAccountId: this.accountId, symbolId: [s.id] });
      const d = Number(res.symbol?.[0]?.digits);
      this.digits.set(s.id, Number.isFinite(d) ? d : 5);
    }
    return { id: s.id, digits: this.digits.get(s.id) };
  }
  /** The `limit` candles that end at or before `endMs` (newest last). */
  async candles(name, tf, endMs, limit) {
    const plan = TF_PLAN[tf];
    if (!plan) throw new Error(`${this.cfg.label} cannot give ${tf} candles. Pick 1m, 3m, 5m, 15m, 30m, 45m, 1h, 2h, 4h, 6h, 8h, 12h, 1d, 1w or 1M.`);
    await this.ensure();
    const { id, digits } = await this.meta(name);
    const want = Math.max(1, Math.min(limit, 5e3));
    const baseCount = want * plan.mult + plan.mult;
    const span = baseCount * plan.baseMs * 1.6;
    const res = await this.historical(() => this.request(OA.GET_TRENDBARS_REQ, {
      ctidTraderAccountId: this.accountId,
      symbolId: id,
      period: plan.period,
      fromTimestamp: Math.max(0, Math.floor(endMs - span)),
      toTimestamp: Math.floor(endMs),
      count: baseCount
    }, 3e4));
    const bars = (res.trendbar || []).map((t) => decodeTrendbar(t, digits)).sort((a, b) => a.time - b.time);
    const grouped = groupCandles(bars, plan.mult, plan.baseMs);
    return grouped.slice(-want);
  }
  /** Live bid/ask for one symbol. Returns the function that stops it. */
  async watch(name, onTick) {
    await this.ensure();
    const { id } = await this.meta(name);
    let set = this.watchers.get(id);
    if (!set) {
      set = /* @__PURE__ */ new Set();
      this.watchers.set(id, set);
      await this.request(OA.SUBSCRIBE_SPOTS_REQ, { ctidTraderAccountId: this.accountId, symbolId: [id], subscribeToSpotTimestamp: true });
    }
    set.add(onTick);
    const last = this.last.get(id);
    if (last && (last.bid != null || last.ask != null)) onTick({ t: Date.now(), ...last });
    return () => {
      const s = this.watchers.get(id);
      if (!s) return;
      s.delete(onTick);
      if (s.size === 0) {
        this.watchers.delete(id);
        void this.request(OA.UNSUBSCRIBE_SPOTS_REQ, { ctidTraderAccountId: this.accountId, symbolId: [id] }).catch(() => {
        });
      }
    };
  }
  close() {
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
    this.watchers.clear();
    this.teardown();
    this.state = "idle";
  }
};

// server/capital.ts
import WebSocket2 from "ws";
var LIVE_REST = "https://api-capital.backend-capital.com/api/v1";
var DEMO_REST = "https://demo-api-capital.backend-capital.com/api/v1";
var STREAM_URL = "wss://api-streaming-capital.backend-capital.com/connect";
var MIN2 = 6e4;
var HOUR2 = 60 * MIN2;
var DAY = 24 * HOUR2;
var MAX_EPICS_PER_SOCKET = 40;
var MAX_SOCKETS = 5;
var sleep = (ms) => new Promise((r) => setTimeout(r, ms));
var CAPITAL_TF_PLAN = {
  "1m": { res: "MINUTE", baseMs: MIN2, mult: 1 },
  "3m": { res: "MINUTE", baseMs: MIN2, mult: 3 },
  "5m": { res: "MINUTE_5", baseMs: 5 * MIN2, mult: 1 },
  "15m": { res: "MINUTE_15", baseMs: 15 * MIN2, mult: 1 },
  "30m": { res: "MINUTE_30", baseMs: 30 * MIN2, mult: 1 },
  "45m": { res: "MINUTE_15", baseMs: 15 * MIN2, mult: 3 },
  "1h": { res: "HOUR", baseMs: HOUR2, mult: 1 },
  "2h": { res: "HOUR", baseMs: HOUR2, mult: 2 },
  "4h": { res: "HOUR_4", baseMs: 4 * HOUR2, mult: 1 },
  "6h": { res: "HOUR", baseMs: HOUR2, mult: 6 },
  "8h": { res: "HOUR_4", baseMs: 4 * HOUR2, mult: 2 },
  "12h": { res: "HOUR_4", baseMs: 4 * HOUR2, mult: 3 },
  "1d": { res: "DAY", baseMs: DAY, mult: 1 },
  "1w": { res: "WEEK", baseMs: 7 * DAY, mult: 1 },
  "1M": { res: "DAY", baseMs: DAY, mult: 1, monthly: true }
};
var decimals = (n) => {
  const v = Number(n);
  if (!Number.isFinite(v)) return 0;
  const s = String(v);
  if (/e-/i.test(s)) return Math.min(8, Number(s.split(/e-/i)[1]) + (s.split(/e-/i)[0].split(".")[1] || "").length);
  return (s.split(".")[1] || "").length;
};
function categoryOf(type) {
  switch (String(type || "").toUpperCase()) {
    case "CURRENCIES":
      return "forex";
    case "COMMODITIES":
      return "commodities";
    case "CRYPTOCURRENCIES":
      return "crypto";
    case "SHARES":
      return "stocks";
    default:
      return "indices";
  }
}
function toSymbol(m, group = "") {
  const epic = String(m?.epic || "").trim();
  if (!epic) return null;
  const type = String(m.instrumentType || group || "");
  const category = categoryOf(type);
  const seen = Math.max(decimals(m.bid), decimals(m.offer));
  const floor = category === "forex" ? /JPY/i.test(epic) ? 3 : 4 : 2;
  return {
    name: epic,
    description: String(m.instrumentName || epic),
    category,
    group: type ? type.charAt(0) + type.slice(1).toLowerCase().replace(/_/g, " ") : "",
    precision: Math.min(8, Math.max(seen, floor))
  };
}
function groupMonthly(bars) {
  const out = [];
  for (const b of bars) {
    const d = new Date(b.time);
    const t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
    const last = out[out.length - 1];
    if (last && last.time === t) {
      last.high = Math.max(last.high, b.high);
      last.low = Math.min(last.low, b.low);
      last.close = b.close;
      last.volume += b.volume;
    } else out.push({ ...b, time: t });
  }
  return out;
}
var isoNoZone = (ms) => new Date(ms).toISOString().slice(0, 19);
function explain(status, code) {
  const c = String(code || "");
  if (/invalid\.api\.key|api-key/i.test(c) && !/invalid\.details/i.test(c)) return "Capital.com does not accept CAPITAL_API_KEY for this account type. A key made on a demo account only works on demo, and a live key only on live (set CAPITAL_ACCOUNT_TYPE to demo or live).";
  if (/invalid\.details/i.test(c)) return "Capital.com rejected the login. CAPITAL_IDENTIFIER must be your Capital.com login e-mail and CAPITAL_PASSWORD the custom password you chose when you created the API key.";
  if (status === 429 || /too-many/i.test(c)) return "Capital.com says too many requests. Wait a few seconds and try again.";
  if (/session\.token|null\.client\.token/i.test(c)) return "The Capital.com session expired.";
  return `Capital.com refused the request (${c || status}).`;
}
var CapSocket = class {
  constructor(feed) {
    this.feed = feed;
    this.epics = /* @__PURE__ */ new Set();
    /** Epics Capital.com has confirmed on the current connection. */
    this.subscribed = /* @__PURE__ */ new Set();
    this.ws = null;
    this.opening = null;
    this.seq = 0;
    this.pending = /* @__PURE__ */ new Map();
    this.pingTimer = null;
    this.retryTimer = null;
    this.idleTimer = null;
    this.attempts = 0;
    this.dead = false;
  }
  get room() {
    return MAX_EPICS_PER_SOCKET - this.epics.size;
  }
  request(destination, payload, timeoutMs = 1e4) {
    return new Promise((resolve, reject) => {
      if (!this.ws || this.ws.readyState !== WebSocket2.OPEN) return reject(new Error("The Capital.com stream is not connected."));
      const id = String(++this.seq);
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error("Capital.com did not answer the stream request."));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.ws.send(JSON.stringify({ destination, correlationId: id, cst: this.feed.cst, securityToken: this.feed.xst, ...payload ? { payload } : {} }));
    });
  }
  connect() {
    if (this.ws && this.ws.readyState === WebSocket2.OPEN) return Promise.resolve();
    if (this.opening) return this.opening;
    this.opening = (async () => {
      await this.feed.ensureSession();
      const ws = await new Promise((resolve, reject) => {
        const w = new WebSocket2(this.feed.wsUrl);
        const bail = setTimeout(() => {
          w.terminate();
          reject(new Error("Could not open the Capital.com stream (timeout)."));
        }, 15e3);
        w.once("open", () => {
          clearTimeout(bail);
          resolve(w);
        });
        w.once("error", (e) => {
          clearTimeout(bail);
          reject(new Error(`Could not open the Capital.com stream (${e.message}).`));
        });
      });
      this.ws = ws;
      this.subscribed.clear();
      ws.on("message", (raw) => this.onMessage(raw.toString()));
      ws.on("close", () => this.onClose(ws));
      ws.on("error", () => {
      });
      this.pingTimer = setInterval(() => {
        void this.request("ping", void 0, 15e3).catch(() => {
        });
      }, 4 * MIN2);
      try {
        if (this.epics.size) await this.subscribeNow([...this.epics]);
        this.attempts = 0;
      } catch (e) {
        ws.terminate();
        throw e;
      }
    })().finally(() => {
      this.opening = null;
    });
    return this.opening;
  }
  onMessage(text) {
    let m;
    try {
      m = JSON.parse(text);
    } catch {
      return;
    }
    if (m.destination === "quote" && m.payload) {
      this.feed.dispatch(m.payload);
      return;
    }
    const p = m.correlationId != null ? this.pending.get(String(m.correlationId)) : void 0;
    if (!p) return;
    clearTimeout(p.timer);
    this.pending.delete(String(m.correlationId));
    if (String(m.status).toUpperCase() === "OK") p.resolve(m);
    else {
      const code = String(m.payload?.errorCode || "");
      if (/session\.token|client\.token/i.test(code)) this.feed.invalidate();
      p.reject(new Error(code ? explain(401, code) : "Capital.com refused the stream request."));
    }
  }
  onClose(ws) {
    if (this.ws !== ws) return;
    this.ws = null;
    this.subscribed.clear();
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
    for (const [, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(new Error("The Capital.com stream closed."));
    }
    this.pending.clear();
    this.scheduleReconnect();
  }
  scheduleReconnect() {
    if (this.dead || this.retryTimer || this.epics.size === 0) return;
    const wait = Math.min(3e4, 1e3 * 2 ** Math.min(this.attempts++, 5));
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.connect().catch(() => this.scheduleReconnect());
    }, wait);
  }
  /** Sends subscribe messages in groups of 40. Returns the epics Capital.com did not accept (they are dropped). */
  async subscribeNow(epics) {
    const refused = {};
    for (let i = 0; i < epics.length; i += MAX_EPICS_PER_SOCKET) {
      const part = epics.slice(i, i + MAX_EPICS_PER_SOCKET);
      const res = await this.request("marketData.subscribe", { epics: part });
      const subs = res.payload?.subscriptions || {};
      for (const e of part) {
        const s = subs[e];
        if (s && String(s).toUpperCase() !== "PROCESSED") {
          refused[e] = String(s);
          this.epics.delete(e);
        } else this.subscribed.add(e);
      }
    }
    return refused;
  }
  async add(epic) {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    this.epics.add(epic);
    try {
      await this.connect();
      if (!this.subscribed.has(epic)) {
        const refused = await this.subscribeNow([epic]);
        if (refused[epic]) throw new Error(`Capital.com has no live prices for ${epic} (${refused[epic]}).`);
      } else if (!this.epics.has(epic)) {
        throw new Error(`Capital.com has no live prices for ${epic}.`);
      }
    } catch (e) {
      this.epics.delete(epic);
      throw e;
    }
  }
  remove(epic) {
    if (!this.epics.delete(epic)) return;
    this.subscribed.delete(epic);
    if (this.ws && this.ws.readyState === WebSocket2.OPEN) void this.request("marketData.unsubscribe", { epics: [epic] }).catch(() => {
    });
    if (this.epics.size === 0 && !this.idleTimer) {
      this.idleTimer = setTimeout(() => {
        this.idleTimer = null;
        if (this.epics.size === 0) this.ws?.close();
      }, 6e4);
      this.idleTimer.unref?.();
    }
  }
  close() {
    this.dead = true;
    for (const t of [this.retryTimer, this.idleTimer]) if (t) clearTimeout(t);
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.ws?.terminate();
    this.ws = null;
  }
};
var CapitalFeed = class {
  constructor(cfg) {
    this.cfg = cfg;
    this.state = "idle";
    this.error = "";
    this.cst = "";
    this.xst = "";
    this.base = "";
    this.loginP = null;
    this.lastLoginAt = 0;
    this.failedAt = 0;
    this.failedMsg = "";
    this.nextSlot = 0;
    this.symCache = null;
    this.symP = null;
    this.searchCache = /* @__PURE__ */ new Map();
    this.sockets = [];
    this.entries = /* @__PURE__ */ new Map();
    this.last = /* @__PURE__ */ new Map();
    this.keepAlive = null;
  }
  get wsUrl() {
    return this.cfg.wsUrl || STREAM_URL;
  }
  // ---------------- session
  /** Tokens are dropped so the next request logs in again (they last 10 minutes after the last use). */
  invalidate() {
    this.cst = "";
    this.xst = "";
  }
  ensureSession() {
    if (this.cst && this.xst) return Promise.resolve();
    return this.loginP ??= this.login().finally(() => {
      this.loginP = null;
    });
  }
  async login() {
    if (this.failedMsg && Date.now() - this.failedAt < 3e4) throw new Error(this.failedMsg);
    this.state = "connecting";
    const order = this.cfg.accountType === "auto" ? [this.accountType === "demo" ? "demo" : "live", this.accountType === "demo" ? "live" : "demo"] : [this.cfg.accountType];
    const hosts = this.cfg.restUrl ? [{ type: this.cfg.accountType === "demo" ? "demo" : "live", url: this.cfg.restUrl }] : order.map((t) => ({ type: t, url: t === "live" ? LIVE_REST : DEMO_REST }));
    let msg = "";
    for (const h of hosts) {
      const wait = 1100 - (Date.now() - this.lastLoginAt);
      if (wait > 0) await sleep(wait);
      this.lastLoginAt = Date.now();
      let r;
      try {
        r = await fetch(`${h.url}/session`, {
          method: "POST",
          headers: { "X-CAP-API-KEY": this.cfg.apiKey, "Content-Type": "application/json" },
          body: JSON.stringify({ identifier: this.cfg.identifier, password: this.cfg.password, encryptedPassword: false }),
          signal: AbortSignal.timeout(2e4)
        });
      } catch (e) {
        this.state = "error";
        this.error = e?.name === "TimeoutError" ? "Capital.com did not answer the login in time." : `Could not reach Capital.com (${e?.cause?.code || e?.message || e}).`;
        throw new Error(this.error);
      }
      if (r.ok) {
        const cst = r.headers.get("cst") || "";
        const xst = r.headers.get("x-security-token") || "";
        if (!cst || !xst) {
          msg = "Capital.com accepted the login but sent no session tokens.";
          break;
        }
        this.cst = cst;
        this.xst = xst;
        this.base = h.url;
        this.accountType = h.type;
        this.state = "ready";
        this.error = "";
        this.failedMsg = "";
        this.startKeepAlive();
        return;
      }
      const j = await r.json().catch(() => ({}));
      msg = explain(r.status, j.errorCode);
      if (!(r.status === 400 || r.status === 401 || r.status === 403)) break;
    }
    if (hosts.length > 1 && msg) msg += " (tried the live and the demo account)";
    this.state = "error";
    this.error = msg;
    this.failedMsg = msg;
    this.failedAt = Date.now();
    throw new Error(msg);
  }
  startKeepAlive() {
    if (this.keepAlive) return;
    this.keepAlive = setInterval(() => {
      if (this.cst && this.sockets.some((s) => s.epics.size)) void this.api("GET", "/ping").catch(() => {
      });
    }, 5 * MIN2);
    this.keepAlive.unref?.();
  }
  async gate() {
    const now = Date.now();
    const at = Math.max(now, this.nextSlot);
    this.nextSlot = at + 115;
    if (at > now) await sleep(at - now);
  }
  async api(method, path4, retried = false) {
    await this.ensureSession();
    await this.gate();
    let r;
    try {
      r = await fetch(`${this.base}${path4}`, { method, headers: { "X-CAP-API-KEY": this.cfg.apiKey, CST: this.cst, "X-SECURITY-TOKEN": this.xst, "Content-Type": "application/json" }, signal: AbortSignal.timeout(3e4) });
    } catch (e) {
      throw new Error(e?.name === "TimeoutError" ? "Capital.com did not answer in time." : `Could not reach Capital.com (${e?.cause?.code || e?.message || e}).`);
    }
    const j = await r.json().catch(() => ({}));
    if (r.status === 401 && !retried) {
      this.invalidate();
      return this.api(method, path4, true);
    }
    if (r.status === 429 && !retried) {
      await sleep(1200);
      return this.api(method, path4, true);
    }
    if (!r.ok) {
      const code = String(j.errorCode || "");
      if (r.status === 404 || /not-found|epic/i.test(code)) throw new Error(`Capital.com does not know that market (${code || r.status}).`);
      throw new Error(explain(r.status, code));
    }
    const cst = r.headers.get("cst"), xst = r.headers.get("x-security-token");
    if (cst) this.cst = cst;
    if (xst) this.xst = xst;
    return j;
  }
  // ---------------- markets
  addAll(into, list, group = "") {
    for (const m of list || []) {
      const s = toSymbol(m, group);
      if (s && !into.has(s.name)) into.set(s.name, s);
    }
  }
  /** Walks the market navigation tree. Slow (one request per branch), so it is only the fallback. */
  async crawl(into) {
    const queue = [""];
    const deadline = Date.now() + 15e4;
    let requests = 0;
    while (queue.length && requests < 2500 && Date.now() < deadline) {
      const batch = queue.splice(0, 4);
      await Promise.all(batch.map(async (id) => {
        requests++;
        try {
          const j = await this.api("GET", id ? `/marketnavigation/${encodeURIComponent(id)}?limit=500` : "/marketnavigation");
          for (const n of j.nodes || []) if (n?.id) queue.push(String(n.id));
          this.addAll(into, j.markets);
        } catch {
        }
      }));
    }
  }
  /** Every market the account can see. Cached for 6 hours. */
  symbols(force = false) {
    if (!force && this.symCache && Date.now() - this.symCache.at < 6 * HOUR2) return Promise.resolve(this.symCache.list);
    return this.symP ??= (async () => {
      const all = /* @__PURE__ */ new Map();
      let firstErr = null;
      try {
        const j = await this.api("GET", "/markets");
        this.addAll(all, j.markets ?? j.marketDetails);
      } catch (e) {
        firstErr = e;
      }
      if (firstErr && this.state === "error") throw firstErr;
      if (all.size < 300) await this.crawl(all);
      if (!all.size) throw firstErr || new Error("Capital.com returned no markets.");
      const list = [...all.values()].sort((a, b) => a.name.localeCompare(b.name));
      this.symCache = { at: Date.now(), list };
      return list;
    })().finally(() => {
      this.symP = null;
    });
  }
  /** Find markets by name or code, straight from Capital.com (covers anything the cached list is missing). */
  async search(q) {
    const term = q.trim().slice(0, 60);
    if (term.length < 2) return [];
    const hit = this.searchCache.get(term.toLowerCase());
    if (hit && Date.now() - hit.at < 6e4) return hit.list;
    const j = await this.api("GET", `/markets?searchTerm=${encodeURIComponent(term)}`);
    const m = /* @__PURE__ */ new Map();
    this.addAll(m, j.markets ?? j.marketDetails);
    const list = [...m.values()];
    this.searchCache.set(term.toLowerCase(), { at: Date.now(), list });
    return list;
  }
  /** Last price, day change, high and low for up to many epics (50 per request). */
  async snapshot(epics) {
    const out = {};
    for (let i = 0; i < epics.length; i += 50) {
      const part = epics.slice(i, i + 50);
      const j = await this.api("GET", `/markets?epics=${part.map(encodeURIComponent).join(",")}`);
      for (const m of j.marketDetails ?? j.markets ?? []) {
        const epic = String(m?.epic || "");
        if (!epic) continue;
        const bid = Number(m.bid), ask = Number(m.offer);
        const net = Number(m.netChange), pct = Number(m.percentageChange);
        const prev = Number.isFinite(bid) && Number.isFinite(net) ? bid - net : Number.isFinite(bid) && Number.isFinite(pct) && pct > -100 ? bid / (1 + pct / 100) : void 0;
        out[epic] = {
          bid: Number.isFinite(bid) ? bid : void 0,
          ask: Number.isFinite(ask) ? ask : void 0,
          prevClose: prev && prev > 0 ? prev : void 0,
          changePct: Number.isFinite(pct) ? pct : void 0,
          high: Number.isFinite(Number(m.high)) ? Number(m.high) : void 0,
          low: Number.isFinite(Number(m.low)) ? Number(m.low) : void 0,
          status: m.marketStatus ? String(m.marketStatus) : void 0
        };
      }
    }
    return out;
  }
  // ---------------- history
  async window(epic, res, fromMs, toMs) {
    const j = await this.api("GET", `/prices/${encodeURIComponent(epic)}?resolution=${res}&max=1000&from=${isoNoZone(fromMs)}&to=${isoNoZone(toMs)}`);
    const out = [];
    for (const p of j.prices || []) {
      const t = Date.parse(`${String(p.snapshotTimeUTC || "").replace(/Z$/, "")}Z`);
      const o = Number(p.openPrice?.bid), h = Number(p.highPrice?.bid), l = Number(p.lowPrice?.bid), c = Number(p.closePrice?.bid);
      if (!Number.isFinite(t) || ![o, h, l, c].every(Number.isFinite)) continue;
      out.push({ time: t, open: o, high: h, low: l, close: c, volume: Number(p.lastTradedVolume) || 0, closed: true, isTickVolume: true });
    }
    return out.sort((a, b) => a.time - b.time);
  }
  /** The `limit` candles that end at or before `endMs` (newest last), built from bid prices. */
  async candles(epic, tf, endMs, limit) {
    const plan = CAPITAL_TF_PLAN[tf];
    if (!plan) throw new Error(`${this.cfg.label} cannot give ${tf} candles. Pick 1m, 3m, 5m, 15m, 30m, 45m, 1h, 2h, 4h, 6h, 8h, 12h, 1d, 1w or 1M.`);
    const want = Math.max(1, Math.min(limit, 5e3));
    const baseWant = plan.monthly ? (want + 1) * 31 : want * plan.mult + plan.mult;
    let have = [];
    let to = endMs;
    let widen = 1;
    let empty = 0;
    for (let i = 0; i < 24 && have.length < baseWant && empty < 8; i++) {
      const need = Math.min(baseWant - have.length, 1e3);
      const from = Math.max(0, to - Math.ceil(need * widen) * plan.baseMs);
      let got = await this.window(epic, plan.res, from, to);
      for (let k = 0; k < 3 && got.length >= 1e3 && got[got.length - 1].time < to - 3 * plan.baseMs; k++) {
        got = got.concat(await this.window(epic, plan.res, got[got.length - 1].time + 1e3, to));
      }
      if (got.length === 0) {
        empty++;
        widen = Math.min(widen * 2, 16);
      } else {
        empty = 0;
        const seen = new Set(have.map((b) => b.time));
        have = [...got.filter((b) => !seen.has(b.time)), ...have];
        const density = got.length / Math.max(1, (to - from) / plan.baseMs);
        widen = Math.max(1, Math.min(8, 1 / Math.max(density, 0.12)));
      }
      if (from <= 0) break;
      to = (got.length >= 1e3 ? got[0].time : from) - 1e3;
    }
    have.sort((a, b) => a.time - b.time);
    const grouped = plan.monthly ? groupMonthly(have) : groupCandles(have, plan.mult, plan.baseMs);
    return grouped.slice(-want);
  }
  // ---------------- live prices
  /** Called by a socket for every quote. */
  dispatch(p) {
    const epic = String(p?.epic || "");
    const e = this.entries.get(epic);
    if (!e) return;
    const bid = Number(p.bid), ask = Number(p.ofr ?? p.offer ?? p.ask);
    const prev = this.last.get(epic);
    const tick = {
      t: Number(p.timestamp) > 0 ? Number(p.timestamp) : Date.now(),
      bid: Number.isFinite(bid) ? bid : prev?.bid,
      ask: Number.isFinite(ask) ? ask : prev?.ask
    };
    this.last.set(epic, tick);
    for (const l of e.ls) l(tick);
  }
  async subscribe(epic) {
    await this.ensureSession();
    let s = this.sockets.find((x) => x.room > 0);
    if (!s) {
      if (this.sockets.length >= MAX_SOCKETS) throw new Error(`Capital.com allows ${MAX_EPICS_PER_SOCKET} live prices per connection. This app opens up to ${MAX_SOCKETS}: remove some Capital.com symbols from the watchlist.`);
      s = new CapSocket(this);
      this.sockets.push(s);
    }
    await s.add(epic);
    return s;
  }
  /** Live bid/ask for one epic. Many callers can share one subscription. Returns the function that stops it. */
  async watch(epic, onTick) {
    let entry = this.entries.get(epic);
    if (!entry) {
      const fresh = { ls: /* @__PURE__ */ new Set(), socket: null, ready: Promise.resolve() };
      fresh.ready = this.subscribe(epic).then((s) => {
        fresh.socket = s;
      });
      fresh.ready.catch(() => {
        if (this.entries.get(epic) === fresh) this.entries.delete(epic);
      });
      this.entries.set(epic, fresh);
      entry = fresh;
    }
    entry.ls.add(onTick);
    try {
      await entry.ready;
    } catch (e) {
      entry.ls.delete(onTick);
      throw e;
    }
    const last = this.last.get(epic);
    if (last) onTick(last);
    return () => {
      const e = this.entries.get(epic);
      if (!e) return;
      e.ls.delete(onTick);
      if (e.ls.size === 0) {
        this.entries.delete(epic);
        e.socket?.remove(epic);
      }
    };
  }
  close() {
    if (this.keepAlive) clearInterval(this.keepAlive);
    this.keepAlive = null;
    for (const s of this.sockets) s.close();
    this.sockets = [];
    this.entries.clear();
    this.invalidate();
    this.state = "idle";
  }
};

// server/brokers.ts
var BROKER_KEYS = ["pepperstone", "icmarkets", "capital", "fxcm"];
var env = (k) => (process.env[k] || "").trim();
var real = (v) => !!v && !/^MY_|^YOUR_|^TODO/i.test(v);
function ctraderFeed(prefix, label, brokerMatch) {
  const missing = ["CTRADER_CLIENT_ID", "CTRADER_CLIENT_SECRET", `${prefix}_ACCESS_TOKEN`].filter((k) => !real(env(k)));
  const live = /^live$/i.test(env(`${prefix}_ACCOUNT_TYPE`));
  const acc = Number(env(`${prefix}_ACCOUNT_ID`));
  const feed = new CTraderFeed({
    label,
    clientId: env("CTRADER_CLIENT_ID"),
    clientSecret: env("CTRADER_CLIENT_SECRET"),
    accessToken: env(`${prefix}_ACCESS_TOKEN`),
    accountId: Number.isFinite(acc) && acc > 0 ? acc : void 0,
    brokerMatch,
    live,
    url: env("CTRADER_WS_URL") || void 0
    // tests only
  });
  return {
    label,
    configured: missing.length === 0,
    info: () => ({ state: missing.length ? "not_configured" : feed.state, accountType: live ? "live" : "demo", error: feed.error || void 0, missing: missing.length ? missing : void 0 }),
    symbols: () => feed.symbols(),
    candles: (s, tf, end, limit) => feed.candles(s, tf, end, limit),
    watch: (s, cb) => feed.watch(s, cb)
  };
}
function capitalFeed() {
  const apiKey = env("CAPITAL_API_KEY");
  const identifier = env("CAPITAL_IDENTIFIER") || env("CAPITAL_EMAIL");
  const password = env("CAPITAL_PASSWORD") || env("CAPITAL_API_PASSWORD");
  const missing = [["CAPITAL_API_KEY", real(apiKey)], ["CAPITAL_IDENTIFIER", real(identifier)], ["CAPITAL_PASSWORD", !!password]].filter(([, ok]) => !ok).map(([k]) => k);
  const t = env("CAPITAL_ACCOUNT_TYPE").toLowerCase();
  const feed = new CapitalFeed({
    label: "Capital.com",
    apiKey,
    identifier,
    password,
    accountType: t === "live" || t === "demo" ? t : "auto",
    restUrl: env("CAPITAL_API_URL") || void 0,
    // tests only
    wsUrl: env("CAPITAL_WS_URL") || void 0
    // tests only
  });
  return {
    label: "Capital.com",
    configured: missing.length === 0,
    info: () => ({ state: missing.length ? "not_configured" : feed.state, accountType: feed.accountType, error: feed.error || void 0, missing: missing.length ? [...missing] : void 0 }),
    symbols: () => feed.symbols(),
    candles: (s, tf, end, limit) => feed.candles(s, tf, end, limit),
    watch: (s, cb) => feed.watch(s, cb),
    search: (q) => feed.search(q),
    snapshot: (s) => feed.snapshot(s)
  };
}
function fxcmFeed() {
  const base = env("FXCM_BRIDGE_URL").replace(/\/+$/, "");
  const key2 = env("FXCM_BRIDGE_KEY");
  const headers = key2 ? { "x-bridge-key": key2 } : {};
  let lastError = "";
  const get = async (path4) => {
    try {
      const r = await fetch(`${base}${path4}`, { headers, signal: AbortSignal.timeout(3e4) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `The FXCM bridge answered ${r.status}`);
      lastError = "";
      return j;
    } catch (e) {
      lastError = e?.name === "TimeoutError" ? "The FXCM bridge did not answer." : e?.message || String(e);
      throw new Error(lastError);
    }
  };
  return {
    label: "FXCM",
    configured: !!base,
    info: () => ({ state: !base ? "not_configured" : lastError ? "error" : "idle", error: lastError || void 0, missing: base ? void 0 : ["FXCM_BRIDGE_URL"] }),
    symbols: async () => (await get("/symbols")).symbols,
    candles: async (s, tf, end, limit) => (await get(`/candles?symbol=${encodeURIComponent(s)}&tf=${tf}&end=${end}&limit=${limit}`)).candles,
    watch: async (s, cb) => {
      const ctrl = new AbortController();
      const r = await fetch(`${base}/stream?symbol=${encodeURIComponent(s)}`, { headers, signal: ctrl.signal });
      if (!r.ok || !r.body) throw new Error(`The FXCM bridge could not stream ${s} (${r.status}).`);
      const reader = r.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      void (async () => {
        try {
          for (; ; ) {
            const { done, value } = await reader.read();
            if (done) break;
            buf += dec.decode(value, { stream: true });
            let i;
            while ((i = buf.indexOf("\n\n")) >= 0) {
              const block = buf.slice(0, i);
              buf = buf.slice(i + 2);
              const line = block.split("\n").find((l) => l.startsWith("data:"));
              if (line) {
                try {
                  cb(JSON.parse(line.slice(5)));
                } catch {
                }
              }
            }
          }
        } catch {
        }
      })();
      return () => ctrl.abort();
    }
  };
}
var feeds = null;
function getBrokers() {
  return feeds ??= {
    pepperstone: ctraderFeed("PEPPERSTONE", "Pepperstone", /pepperstone/i),
    icmarkets: ctraderFeed("ICMARKETS", "IC Markets", /ic\s*markets|icmarkets/i),
    capital: capitalFeed(),
    fxcm: fxcmFeed()
  };
}
var SYMBOL_OK = /^[A-Za-z0-9._#\-/ ]{1,40}$/;
var MAX_QUOTE_SYMBOLS = 150;
function mountBrokers(app2) {
  const pick = (req, res) => {
    const id = String(req.params.id);
    const f = BROKER_KEYS.includes(id) ? getBrokers()[id] : null;
    if (!f) {
      res.status(404).json({ error: "Unknown broker." });
      return null;
    }
    if (!f.configured) {
      res.status(503).json({ error: `${f.label} is not set up. Missing: ${(f.info().missing || []).join(", ")}.` });
      return null;
    }
    return f;
  };
  const fail = (res, e) => {
    if (!res.headersSent) res.status(502).json({ error: e?.message || String(e) });
  };
  app2.get("/api/broker/status", (_req, res) => {
    const out = {};
    for (const k of BROKER_KEYS) {
      const f = getBrokers()[k];
      out[k] = { label: f.label, configured: f.configured, ...f.info() };
    }
    res.json(out);
  });
  app2.get("/api/broker/:id/symbols", async (req, res) => {
    const f = pick(req, res);
    if (!f) return;
    try {
      res.json({ symbols: await f.symbols() });
    } catch (e) {
      fail(res, e);
    }
  });
  app2.get("/api/broker/:id/search", async (req, res) => {
    const f = pick(req, res);
    if (!f) return;
    if (!f.search) {
      res.status(404).json({ error: `${f.label} has no search.` });
      return;
    }
    const q = String(req.query.q || "").trim();
    if (q.length < 2 || q.length > 60) {
      res.status(400).json({ error: "Type 2 to 60 characters." });
      return;
    }
    try {
      res.json({ symbols: await f.search(q) });
    } catch (e) {
      fail(res, e);
    }
  });
  app2.get("/api/broker/:id/quotes", async (req, res) => {
    const f = pick(req, res);
    if (!f) return;
    const symbols = [...new Set(String(req.query.symbols || "").split(",").map((s) => s.trim()).filter(Boolean))];
    if (symbols.length === 0 || symbols.length > MAX_QUOTE_SYMBOLS || !symbols.every((s) => SYMBOL_OK.test(s))) {
      res.status(400).json({ error: `Send 1 to ${MAX_QUOTE_SYMBOLS} symbols.` });
      return;
    }
    let closed = false;
    const stops = [];
    const timers = [];
    req.on("close", () => {
      closed = true;
      stops.forEach((s) => s());
      timers.forEach(clearInterval);
    });
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" });
    res.write(": connected\n\n");
    const send = (event, data) => {
      if (!closed && !res.writableEnded) res.write(`${event ? `event: ${event}
` : ""}data: ${JSON.stringify(data)}

`);
    };
    timers.push(setInterval(() => {
      if (!closed) res.write(": ping\n\n");
    }, 15e3));
    if (f.snapshot) {
      const snap = async () => {
        try {
          send("snapshot", await f.snapshot(symbols));
        } catch (e) {
          send("problem", { error: e?.message || String(e) });
        }
      };
      await snap();
      timers.push(setInterval(snap, 6e4));
    }
    await Promise.all(symbols.map(async (s) => {
      try {
        const stop = await f.watch(s, (t) => send(null, { s, ...t }));
        if (closed) stop();
        else stops.push(stop);
      } catch (e) {
        send("problem", { symbol: s, error: e?.message || String(e) });
      }
    }));
  });
  app2.get("/api/broker/:id/candles", async (req, res) => {
    const f = pick(req, res);
    if (!f) return;
    const symbol = String(req.query.symbol || "");
    if (!SYMBOL_OK.test(symbol)) {
      res.status(400).json({ error: "Bad symbol." });
      return;
    }
    const end = Number(req.query.end) > 0 ? Number(req.query.end) : Date.now();
    const limit = Math.max(1, Math.min(Number(req.query.limit) || 1e3, 5e3));
    try {
      res.json({ candles: await f.candles(symbol, String(req.query.tf || "15m"), end, limit) });
    } catch (e) {
      fail(res, e);
    }
  });
  app2.get("/api/broker/:id/stream", async (req, res) => {
    const f = pick(req, res);
    if (!f) return;
    const symbol = String(req.query.symbol || "");
    if (!SYMBOL_OK.test(symbol)) {
      res.status(400).json({ error: "Bad symbol." });
      return;
    }
    let stop = null;
    let closed = false;
    req.on("close", () => {
      closed = true;
      stop?.();
    });
    try {
      res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" });
      res.write(": connected\n\n");
      const ka = setInterval(() => res.write(": ping\n\n"), 15e3);
      req.on("close", () => clearInterval(ka));
      const s = await f.watch(symbol, (t) => {
        if (!closed) res.write(`data: ${JSON.stringify(t)}

`);
      });
      if (closed) s();
      else stop = s;
    } catch (e) {
      if (!res.writableEnded) {
        res.write(`event: problem
data: ${JSON.stringify({ error: e?.message || String(e) })}

`);
        res.end();
      }
    }
  });
}

// server/bybit.ts
var HOSTS = ["https://api.bybit.com", "https://api.bytick.com"];
var ALLOWED = /^\/v5\/market\/(kline|instruments-info|tickers|time|orderbook|index-price-kline|mark-price-kline)$/;
function mountBybit(app2) {
  app2.get("/api/bybit/*", async (req, res) => {
    const path4 = req.path.replace(/^\/api\/bybit/, "");
    if (!ALLOWED.test(path4)) {
      res.status(404).json({ error: "Not a public Bybit market endpoint." });
      return;
    }
    const qs = req.originalUrl.includes("?") ? req.originalUrl.slice(req.originalUrl.indexOf("?")) : "";
    let lastStatus = 502;
    for (const host of HOSTS) {
      try {
        const r = await fetch(`${host}${path4}${qs}`);
        if (!r.ok) {
          lastStatus = r.status;
          continue;
        }
        res.status(200).type("application/json").send(await r.text());
        return;
      } catch {
      }
    }
    res.status(lastStatus).json({ error: "Bybit could not be reached from the server." });
  });
}

// server.ts
dotenv.config();
var PROVIDERS = ["gemini", "nvidia", "groq", "bazaarlink"];
var __dirname = path3.dirname(fileURLToPath(import.meta.url));
var PORT = Number(process.env.PORT || 3e3);
var KEY_ENV = {
  gemini: "GEMINI_API_KEY",
  nvidia: "NVIDIA_API_KEY",
  groq: "GROQ_API_KEY",
  bazaarlink: "BAZAARLINK_API_KEY"
};
var key = (p) => process.env[KEY_ENV[p]]?.trim() || "";
var isReal = (k) => !!k && !/^MY_|^YOUR_|^TODO/i.test(k);
var configured = (p) => isReal(key(p));
var BASE = {
  nvidia: "https://integrate.api.nvidia.com/v1",
  groq: "https://api.groq.com/openai/v1",
  bazaarlink: (process.env.BAZAARLINK_BASE_URL || "https://api.bazaarlink.ai/v1").trim().replace(/\/+$/, "")
};
var app = express();
app.use(express.json({ limit: "60mb" }));
mountSync(app);
app.get("/api/dukascopy/candles", dukascopyCandles);
mountBybit(app);
mountBrokers(app);
app.get("/api/ai/providers", (_req, res) => {
  res.json({ gemini: configured("gemini"), nvidia: configured("nvidia"), groq: configured("groq"), bazaarlink: configured("bazaarlink") });
});
app.get("/api/ai/youtube", async (req, res) => {
  try {
    res.json(await fetchYouTubeInfo(String(req.query.url || "")));
  } catch (e) {
    res.status(e?.message?.includes("does not look") ? 400 : 502).json({ error: e?.cause?.message ? `${e.message} (${e.cause.message})` : e?.message || String(e) });
  }
});
app.get("/api/ai/youtube/frames", async (req, res) => {
  const ctrl = new AbortController();
  res.on("close", () => ctrl.abort());
  try {
    const max = Number(req.query.max);
    res.json(await fetchYouTubeFrames(String(req.query.url || ""), { maxFrames: Number.isFinite(max) && max > 0 ? max : void 0, signal: ctrl.signal }));
  } catch (e) {
    if (ctrl.signal.aborted) return;
    const msg = e?.message || String(e);
    res.status(/does not look/.test(msg) ? 400 : /already capturing/.test(msg) ? 429 : 502).json({ error: msg });
  }
});
var NVIDIA_SKIP = /embed|rerank|retriev|guard|reward|safety|parse|ocr|clip|tts|asr|whisper|riva|stable|sdxl|flux|cosmos|molmim|diffusion|segment|nvclip|audio|speech|translate|fuyu|kosmos|deplot|bge|arctic-embed|snowflake/i;
var NVIDIA_VISION = /vision|-vl|vl-|neva|paligemma|pixtral|llama-3\.2-(11|90)b|phi-3(\.5)?-vision|phi-4-multimodal|gemma-3-(4|12|27)b|llama-4/i;
var GROQ_SKIP = /whisper|tts|playai|guard|embed|orpheus/i;
var GROQ_VISION = /llama-4|vision|-vl\b/i;
var num = (v) => v === void 0 || v === null || v === "" ? NaN : Number(v);
async function listModels(p) {
  if (!configured(p)) throw new Error(`${KEY_ENV[p]} is not set. Add it in AI Studio \u2192 Secrets, then reload.`);
  if (p === "gemini") {
    const ai = new GoogleGenAI({ apiKey: key(p) });
    const out = [];
    const pager = await ai.models.list();
    for await (const m of pager) {
      const actions = m.supportedActions || [];
      if (actions.length && !actions.includes("generateContent")) continue;
      const id = String(m.name || "").replace(/^models\//, "");
      if (!id || /embed|imagen|veo|tts|aqa|image-generation|live|native-audio/i.test(id)) continue;
      out.push({ id, name: m.displayName || id, vision: true, context: m.inputTokenLimit });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }
  const r = await fetch(`${BASE[p]}/models`, { headers: { Authorization: `Bearer ${key(p)}` } });
  if (!r.ok) throw new Error(`${p} model list failed (${r.status}): ${(await r.text()).slice(0, 200)}`);
  const j = await r.json();
  const data = Array.isArray(j) ? j : j.data || [];
  if (p === "groq") {
    return data.filter((m) => m.active !== false && !GROQ_SKIP.test(String(m.id))).map((m) => ({
      id: String(m.id),
      name: String(m.id),
      vision: GROQ_VISION.test(String(m.id)),
      context: m.context_window
    })).sort((a, b) => a.id.localeCompare(b.id));
  }
  if (p === "bazaarlink") {
    const isFree = (m) => {
      const id = String(m.id);
      if (/free/i.test(id)) return true;
      const pr = num(m.pricing?.prompt ?? m.pricing?.input), co = num(m.pricing?.completion ?? m.pricing?.output);
      return pr === 0 && co === 0;
    };
    const hasImage = (m) => {
      const mods = m.architecture?.input_modalities ?? m.input_modalities ?? m.modalities?.input ?? m.capabilities?.input;
      if (Array.isArray(mods)) return mods.some((x) => /image|vision/i.test(x));
      return !!(m.supports_vision ?? m.vision ?? m.capabilities?.vision);
    };
    return data.filter((m) => m?.id).filter((m) => {
      const out = m.architecture?.output_modalities ?? m.output_modalities;
      return !Array.isArray(out) || out.includes("text");
    }).map((m) => ({
      id: String(m.id),
      name: m.name || String(m.id),
      free: isFree(m),
      vision: hasImage(m),
      context: m.context_length ?? m.context_window
    })).sort((a, b) => Number(!!b.free) - Number(!!a.free) || a.name.localeCompare(b.name));
  }
  return data.map((m) => String(m.id)).filter((id) => !NVIDIA_SKIP.test(id)).map((id) => ({ id, name: id, vision: NVIDIA_VISION.test(id) })).sort((a, b) => a.id.localeCompare(b.id));
}
app.get("/api/ai/models", async (req, res) => {
  const p = String(req.query.provider || "");
  if (!PROVIDERS.includes(p)) return res.status(400).json({ error: "Unknown provider" });
  try {
    res.json({ models: await listModels(p) });
  } catch (e) {
    res.status(502).json({ error: e?.message || String(e) });
  }
});
function toOpenAi(messages) {
  return messages.map((m) => {
    const imgs = m.role === "user" ? m.images || [] : [];
    if (imgs.length) {
      return {
        role: m.role,
        content: [
          { type: "text", text: m.content },
          ...imgs.map((url) => ({ type: "image_url", image_url: { url } }))
        ]
      };
    }
    return { role: m.role, content: m.content };
  });
}
function dataUrlParts(url) {
  const m = /^data:([^;]+);base64,(.*)$/.exec(url);
  return m ? { mimeType: m[1], data: m[2] } : null;
}
app.post("/api/ai/chat", async (req, res) => {
  const { provider, model, messages } = req.body;
  if (!provider || !model || !Array.isArray(messages)) return res.status(400).json({ error: "provider, model and messages are required" });
  if (!PROVIDERS.includes(provider)) return res.status(400).json({ error: "Unknown provider" });
  if (!configured(provider)) return res.status(400).json({ error: `${KEY_ENV[provider]} is not set in AI Studio Secrets.` });
  const ctrl = new AbortController();
  res.on("close", () => ctrl.abort());
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();
  const send = (o) => res.write(`data: ${JSON.stringify(o)}

`);
  try {
    if (provider === "gemini") {
      const ai = new GoogleGenAI({ apiKey: key(provider) });
      const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
      const contents = messages.filter((m) => m.role !== "system").map((m) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [
          // Gemini can watch public YouTube videos natively (picture and audio). Video goes before the text.
          ...m.role === "user" ? (m.videos || []).map(parseYouTubeId).filter(Boolean).map((id) => ({ fileData: { fileUri: youTubeWatchUrl(id) } })) : [],
          { text: m.content },
          ...(m.images || []).map(dataUrlParts).filter(Boolean).map((p) => ({ inlineData: p })),
          ...(m.files || []).map((f) => dataUrlParts(f.data)).filter(Boolean).map((p) => ({ inlineData: p }))
        ]
      }));
      const stream = await ai.models.generateContentStream({
        model,
        contents,
        config: { systemInstruction: system || void 0, abortSignal: ctrl.signal }
      });
      for await (const chunk of stream) {
        const t = chunk.text;
        if (t) send({ t });
      }
    } else {
      const r = await fetch(`${BASE[provider]}/chat/completions`, {
        method: "POST",
        signal: ctrl.signal,
        headers: {
          Authorization: `Bearer ${key(provider)}`,
          "Content-Type": "application/json",
          Accept: "text/event-stream"
        },
        body: JSON.stringify({ model, messages: toOpenAi(messages), stream: true, temperature: 0.3, max_tokens: 6e3 })
      });
      if (!r.ok || !r.body) {
        let detail = (await r.text()).slice(0, 400);
        try {
          detail = JSON.parse(detail)?.error?.message || JSON.parse(detail)?.detail || detail;
        } catch {
        }
        throw new Error(`${provider} ${r.status}: ${detail}`);
      }
      const reader = r.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (; ; ) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let nl;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line.startsWith("data:")) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === "[DONE]") continue;
          try {
            const j = JSON.parse(payload);
            if (j.error) throw new Error(j.error.message || JSON.stringify(j.error));
            const t = j.choices?.[0]?.delta?.content;
            if (t) send({ t });
          } catch (e) {
            if (e?.message && !(e instanceof SyntaxError)) throw e;
          }
        }
      }
    }
    res.write("data: [DONE]\n\n");
  } catch (e) {
    if (!ctrl.signal.aborted) send({ error: e?.cause?.message ? `${e.message} (${e.cause.message})` : e?.message || String(e) });
  } finally {
    res.end();
  }
});
async function start() {
  if (process.env.NODE_ENV !== "production") {
    const { createServer } = await import("vite");
    const vite = await createServer({ server: { middlewareMode: true }, appType: "spa" });
    app.use(vite.middlewares);
  } else {
    const dist = path3.join(__dirname, "dist");
    app.use(express.static(dist));
    app.get("*", (_req, res) => res.sendFile(path3.join(dist, "index.html")));
  }
  app.listen(PORT, "0.0.0.0", () => console.log(`ApexChart on http://0.0.0.0:${PORT}`));
}
start();

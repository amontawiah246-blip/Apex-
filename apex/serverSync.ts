/**
 * Cloud database sync (server side only).
 *
 * Everything the app wants to keep (workspace, screenshots, chats) is stored as rows of ONE table:
 *   app_store(user_id, kind, k, value, updated_at)
 * The browser never sees database credentials: it only calls /api/sync/*.
 *
 * Connection (read from environment variables / AI Studio Secrets), first match wins:
 *   DATABASE_URL            postgres://user:pass@host:5432/db   |  mysql://user:pass@host:3306/db  |  sqlite:./data/apex.db
 *   DB_TYPE (postgres|mysql, default postgres) + DB_HOST + DB_PORT + DB_USER + DB_PASSWORD + DB_NAME
 *   DB_SOCKET (or INSTANCE_UNIX_SOCKET)  Cloud SQL unix socket folder, used instead of DB_HOST
 *
 * Who may use it:
 *   OWNER_EMAIL             only this Google account (verified through Firebase Auth) may read or write.
 *   FIREBASE_PROJECT_ID     optional, otherwise read from firebase-applet-config.json
 *   FIREBASE_WEB_CONFIG     optional JSON of the Firebase web config (otherwise firebase-applet-config.json)
 * Without OWNER_EMAIL the routes are open to anyone who can reach the server; /api/sync/status says so.
 */
import fs from 'fs';
import path from 'path';
import type { Express, NextFunction, Request, Response } from 'express';

type Dialect = 'postgres' | 'mysql' | 'sqlite';

interface Db {
  dialect: Dialect;
  all(sql: string, params?: unknown[]): Promise<any[]>;
  run(sql: string, params?: unknown[]): Promise<void>;
}

export const KINDS = ['workspace', 'image', 'chat', 'chartchats'] as const;
type Kind = (typeof KINDS)[number];

/* ------------------------------------------------------------------ connection */

function parseUrl(url: string): { dialect: Dialect; conn: any } {
  if (/^sqlite:/i.test(url)) return { dialect: 'sqlite', conn: url.replace(/^sqlite:(\/\/)?/i, '') || ':memory:' };
  if (/^postgres(ql)?:/i.test(url)) return { dialect: 'postgres', conn: { connectionString: url } };
  if (/^mysql:/i.test(url)) return { dialect: 'mysql', conn: url };
  throw new Error('DATABASE_URL must start with postgres://, mysql:// or sqlite:');
}

function readConfig(): { dialect: Dialect; conn: any } | null {
  const url = process.env.DATABASE_URL?.trim();
  if (url && !/^MY_|^YOUR_/i.test(url)) return parseUrl(url);
  const host = process.env.DB_HOST?.trim();
  const socket = (process.env.DB_SOCKET || process.env.INSTANCE_UNIX_SOCKET || '').trim();
  const user = process.env.DB_USER?.trim();
  const database = process.env.DB_NAME?.trim();
  if (!(host || socket) || !user || !database) return null;
  const dialect: Dialect = /mysql/i.test(process.env.DB_TYPE || '') ? 'mysql' : 'postgres';
  const password = process.env.DB_PASSWORD ?? '';
  if (dialect === 'mysql') {
    return { dialect, conn: socket ? { socketPath: socket, user, password, database } : { host, port: Number(process.env.DB_PORT || 3306), user, password, database } };
  }
  return { dialect, conn: { host: socket || host, port: socket ? undefined : Number(process.env.DB_PORT || 5432), user, password, database } };
}

let dbPromise: Promise<Db | null> | null = null;
let dbError = '';

async function connect(): Promise<Db | null> {
  const cfg = readConfig();
  if (!cfg) return null;
  const longText = cfg.dialect === 'mysql' ? 'LONGTEXT' : 'TEXT';
  let db: Db;
  if (cfg.dialect === 'sqlite') {
    const { DatabaseSync } = await import('node:sqlite');
    if (cfg.conn !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(cfg.conn)), { recursive: true });
    const sql = new DatabaseSync(cfg.conn);
    db = {
      dialect: 'sqlite',
      all: async (q, p = []) => sql.prepare(q).all(...(p as any[])) as any[],
      run: async (q, p = []) => { sql.prepare(q).run(...(p as any[])); },
    };
  } else if (cfg.dialect === 'postgres') {
    const pg: any = await import('pg');
    const Pool = pg.Pool || pg.default?.Pool;
    const pool = new Pool({ ...cfg.conn, max: 4, connectionTimeoutMillis: 10000 });
    const num = (s: string) => { let i = 0; return s.replace(/\?/g, () => `$${++i}`); };
    db = {
      dialect: 'postgres',
      all: async (q, p = []) => (await pool.query(num(q), p)).rows,
      run: async (q, p = []) => { await pool.query(num(q), p); },
    };
  } else {
    const mysql: any = await import('mysql2/promise');
    const create = mysql.createPool || mysql.default?.createPool;
    const pool = create(typeof cfg.conn === 'string' ? cfg.conn : { ...cfg.conn, connectionLimit: 4, connectTimeout: 10000 });
    db = {
      dialect: 'mysql',
      all: async (q, p = []) => (await pool.query(q, p))[0] as any[],
      run: async (q, p = []) => { await pool.query(q, p); },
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

function getDb(): Promise<Db | null> {
  if (!dbPromise) {
    dbPromise = connect().catch((e) => {
      dbError = e?.message || String(e);
      console.error('[sync] database connection failed:', dbError);
      dbPromise = null; // try again on the next request
      return null;
    });
  }
  return dbPromise;
}

/** Insert or update, but never replace a NEWER row with an older one. Returns the row now stored. */
async function putItem(db: Db, user: string, kind: Kind, k: string, value: string, updatedAt: number) {
  if (db.dialect === 'mysql') {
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
  const row = (await db.all('SELECT updated_at FROM app_store WHERE user_id = ? AND kind = ? AND k = ?', [user, kind, k]))[0];
  return { stored: Number(row?.updated_at ?? updatedAt) };
}

/* ------------------------------------------------------------------ who is calling */

function firebaseWebConfig(): any | null {
  try {
    if (process.env.FIREBASE_WEB_CONFIG) return JSON.parse(process.env.FIREBASE_WEB_CONFIG);
    const f = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch { /* ignore */ }
  return null;
}

const ownerEmail = () => (process.env.OWNER_EMAIL || '').trim().toLowerCase();

let jwks: any = null;
async function verifyOwner(token: string): Promise<string> {
  const { createRemoteJWKSet, jwtVerify } = await import('jose');
  const projectId = process.env.FIREBASE_PROJECT_ID?.trim() || firebaseWebConfig()?.projectId;
  if (!projectId) throw new Error('FIREBASE_PROJECT_ID is not set');
  jwks ??= createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'));
  const { payload } = await jwtVerify(token, jwks, { issuer: `https://securetoken.google.com/${projectId}`, audience: projectId });
  const email = String(payload.email || '').toLowerCase();
  if (!email || payload.email_verified === false) throw new Error('email not verified');
  return email;
}

/** Sets res.locals.user. Open mode (no OWNER_EMAIL) uses the user id "owner". */
async function auth(req: Request, res: Response, next: NextFunction) {
  const owner = ownerEmail();
  if (!owner) { res.locals.user = 'owner'; return next(); }
  const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
  if (!m) return res.status(401).json({ error: 'sign-in required' });
  try {
    const email = await verifyOwner(m[1]);
    if (email !== owner) return res.status(403).json({ error: 'this account is not allowed' });
    res.locals.user = email;
    next();
  } catch (e: any) {
    res.status(401).json({ error: `sign-in not accepted: ${e?.message || e}` });
  }
}

/* ------------------------------------------------------------------ routes */

const okKind = (v: unknown): v is Kind => typeof v === 'string' && (KINDS as readonly string[]).includes(v);
const okKey = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 180;

export function mountSync(app: Express) {
  const needDb = async (res: Response) => {
    const db = await getDb();
    if (!db) res.status(503).json({ error: dbError ? `database unavailable: ${dbError}` : 'database not configured' });
    return db;
  };

  app.get('/api/sync/status', async (_req, res) => {
    const cfg = readConfig();
    const db = cfg ? await getDb() : null;
    res.json({
      enabled: !!db,
      configured: !!cfg,
      dialect: cfg?.dialect ?? null,
      error: cfg && !db ? dbError || 'connecting' : '',
      protected: !!ownerEmail(),
      hasFirebase: !!firebaseWebConfig(),
    });
  });

  // Public web config (not a secret) so the browser can offer "Sign in with Google".
  app.get('/api/sync/config', (_req, res) => res.json({ firebase: firebaseWebConfig() }));

  app.get('/api/sync/list', auth, async (req, res) => {
    const db = await needDb(res); if (!db) return;
    if (!okKind(req.query.kind)) return res.status(400).json({ error: 'bad kind' });
    const rows = await db.all('SELECT k, updated_at FROM app_store WHERE user_id = ? AND kind = ? ORDER BY updated_at DESC', [res.locals.user, req.query.kind]);
    res.json(rows.map((r) => ({ k: r.k, updatedAt: Number(r.updated_at) })));
  });

  app.get('/api/sync/item', auth, async (req, res) => {
    const db = await needDb(res); if (!db) return;
    if (!okKind(req.query.kind) || !okKey(req.query.k)) return res.status(400).json({ error: 'bad request' });
    const row = (await db.all('SELECT value, updated_at FROM app_store WHERE user_id = ? AND kind = ? AND k = ?', [res.locals.user, req.query.kind, req.query.k]))[0];
    if (!row) return res.status(404).json({ error: 'not found' });
    res.json({ value: row.value, updatedAt: Number(row.updated_at) });
  });

  app.put('/api/sync/item', auth, async (req, res) => {
    const db = await needDb(res); if (!db) return;
    const { kind, k, value, updatedAt } = req.body || {};
    if (!okKind(kind) || !okKey(k) || typeof value !== 'string' || !Number.isFinite(updatedAt)) return res.status(400).json({ error: 'bad request' });
    try {
      const r = await putItem(db, res.locals.user, kind, k, value, Math.floor(updatedAt));
      res.json({ ok: true, applied: r.stored === Math.floor(updatedAt), updatedAt: r.stored });
    } catch (e: any) {
      res.status(500).json({ error: e?.message || String(e) });
    }
  });

  app.delete('/api/sync/item', auth, async (req, res) => {
    const db = await needDb(res); if (!db) return;
    if (!okKind(req.query.kind) || !okKey(req.query.k)) return res.status(400).json({ error: 'bad request' });
    await db.run('DELETE FROM app_store WHERE user_id = ? AND kind = ? AND k = ?', [res.locals.user, req.query.kind, req.query.k]);
    res.json({ ok: true });
  });
}

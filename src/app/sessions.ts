// Sign-in sessions, stored so they cost as few row writes as possible. The
// free plan allows 100,000 written rows a day, and Persei's own SQLite store
// writes one (plus its indexes) on every request, even for a visitor with no
// cookie. This one saves a session only once something is in it, and rewrites
// it only when its data changes. (Persei sets the cookie once, so a session
// ends 30 days after sign-in however often it's used; refreshing the row
// would keep nothing alive.)
import type { SessionStore } from "persei/session.ts";
import type { Db } from "../db/types.ts";

/** How often expired sessions are swept, at most. */
const SWEEP_MS = 60 * 60_000;

export class SessionTable implements SessionStore {
  readonly #db: Db;
  #sweepAfter = 0;

  constructor(db: Db) {
    this.#db = db;
    db.exec(`CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, data TEXT NOT NULL, expires_at INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions (expires_at);`);
  }

  get(id: string): Promise<Record<string, unknown> | undefined> {
    const row = this.#row(id);
    if (!row || row.expires_at <= Date.now()) return Promise.resolve(undefined);
    return Promise.resolve(JSON.parse(row.data) as Record<string, unknown>);
  }

  set(id: string, data: Record<string, unknown>, maxAgeSeconds: number): Promise<void> {
    const now = Date.now();
    const json = JSON.stringify(data);
    const row = this.#row(id);
    const live = row && row.expires_at > now;
    const empty = json === "{}";
    if (!live && empty) {
      // Nothing to keep: a visitor, an assistant, a health check.
      if (row) this.#db.prepare("DELETE FROM sessions WHERE id = ?").run(id);
    } else if (!live || row.data !== json) {
      // A changed session keeps its expiry, which matches its cookie's.
      this.#db.prepare(`INSERT INTO sessions (id, data, expires_at) VALUES (?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET data = excluded.data, expires_at = excluded.expires_at`)
        .run(id, json, live ? row.expires_at : now + maxAgeSeconds * 1000);
    }
    if (now >= this.#sweepAfter) {
      this.#db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(now);
      this.#sweepAfter = now + SWEEP_MS;
    }
    return Promise.resolve();
  }

  destroy(id: string): Promise<void> {
    this.#db.prepare("DELETE FROM sessions WHERE id = ?").run(id);
    return Promise.resolve();
  }

  #row(id: string): { data: string; expires_at: number } | undefined {
    return this.#db.prepare("SELECT data, expires_at FROM sessions WHERE id = ?").get(id) as
      { data: string; expires_at: number } | undefined;
  }
}

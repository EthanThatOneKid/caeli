// Brings a database's schema up to date, and runs work atomically.
import { migrations } from "./migrations.ts";
import type { Db } from "./types.ts";

export type { Db } from "./types.ts";

/** Applies every migration not yet run, each in its own transaction. */
export function migrate(db: Db): void {
  db.exec("CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)");
  const row = db.prepare("SELECT version FROM schema_version").get() as { version: number } | undefined;
  if (!row) db.prepare("INSERT INTO schema_version (version) VALUES (0)").run();
  for (let i = row?.version ?? 0; i < migrations.length; i++) {
    transaction(db, () => {
      db.exec(migrations[i] ?? "");
      db.prepare("UPDATE schema_version SET version = ?").run(i + 1);
    });
  }
}

/** The schema version a database is at: how many migrations have run. */
export function schemaVersion(db: Db): number {
  const row = db.prepare("SELECT version FROM schema_version").get() as { version: number } | undefined;
  return row?.version ?? 0;
}

/** Runs `fn` atomically. Nested calls join the outer transaction. */
export function transaction<T>(db: Db, fn: () => T): T {
  if (depth.get(db)) return fn();
  depth.set(db, true);
  try {
    return db.transaction(fn);
  } finally {
    depth.delete(db);
  }
}

const depth = new WeakMap<Db, boolean>();

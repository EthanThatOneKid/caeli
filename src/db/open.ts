// Opens the database and brings its schema up to date.
import { Database } from "andromeda:sqlite";
import { migrations } from "./migrations.ts";

export type Db = Database;

export function openDb(path: string): Db {
  const db = new Database(path);
  db.exec("PRAGMA foreign_keys = ON");
  if (path !== ":memory:") db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA busy_timeout = 5000");
  migrate(db);
  return db;
}

export function migrate(db: Db): void {
  const row = db.prepare("PRAGMA user_version").get() as { user_version: number };
  for (let i = row.user_version; i < migrations.length; i++) {
    transaction(db, () => {
      db.exec(migrations[i] ?? "");
      db.exec(`PRAGMA user_version = ${i + 1}`);
    });
  }
}

/** Runs `fn` atomically. Nested calls join the outer transaction. */
export function transaction<T>(db: Db, fn: () => T): T {
  if (depth.get(db)) return fn();
  depth.set(db, true);
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  } finally {
    depth.delete(db);
  }
}

const depth = new WeakMap<Db, boolean>();

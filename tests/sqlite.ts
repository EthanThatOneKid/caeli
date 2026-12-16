// An in-memory database on Node's built-in SQLite, for the fast unit tests.
// Production uses a Durable Object's SQLite (src/db/durable.ts); the workers
// tests run the same checks against that.
import { DatabaseSync } from "node:sqlite";
import { migrate } from "../src/db/open.ts";
import type { Db } from "../src/db/types.ts";

/** A fresh, migrated database that enforces foreign keys, as Durable Objects do. */
export function memoryDb(): Db {
  const db = emptyDb();
  migrate(db);
  return db;
}

/** The same, before any migration has run. */
export function emptyDb(): Db {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON");
  const db: Db = {
    exec: (sql) => sqlite.exec(sql),
    prepare(sql) {
      const statement = sqlite.prepare(sql);
      return {
        run: (...params) => ({ changes: Number(statement.run(...params).changes) }),
        get: (...params) => statement.get(...params),
        all: (...params) => statement.all(...params),
      };
    },
    transaction(fn) {
      sqlite.exec("BEGIN IMMEDIATE");
      try {
        const result = fn();
        sqlite.exec("COMMIT");
        return result;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  };
  return db;
}

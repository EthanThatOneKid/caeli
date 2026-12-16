// A Durable Object's SQLite storage as a Db. Its SQL API is synchronous, like
// the rest of Caeli's data code, so queries carry over unchanged.
//
// Two differences from plain SQLite are handled here:
// - BEGIN/COMMIT aren't allowed; storage.transactionSync() is the transaction.
// - A cursor reports rows written including index and search-table writes, so
//   run() asks SQLite's changes() for the count of rows the statement changed.
import type { Db, SqlValue, Statement } from "./types.ts";

/** The parts of DurableObjectStorage this needs (a structural type, so tests can pass the real one). */
export interface SqlStorageLike {
  sql: { exec(query: string, ...bindings: SqlValue[]): { toArray(): unknown[] } };
  transactionSync<T>(fn: () => T): T;
}

export function durableDb(storage: SqlStorageLike): Db {
  const { sql } = storage;
  const rows = (query: string, params: SqlValue[]) => sql.exec(query, ...params).toArray();
  return {
    exec(query) {
      sql.exec(query);
    },
    prepare(query): Statement {
      return {
        run(...params) {
          rows(query, params);
          const [row] = sql.exec("SELECT changes() AS n").toArray() as { n: number }[];
          return { changes: row?.n ?? 0 };
        },
        get: (...params) => rows(query, params)[0],
        all: (...params) => rows(query, params),
      };
    },
    transaction: (fn) => storage.transactionSync(fn),
  };
}

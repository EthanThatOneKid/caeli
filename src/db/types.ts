// The SQLite connection Caeli's code is written against. Production is a
// Durable Object's SQLite storage (src/db/durable.ts); tests use Node's
// built-in SQLite (tests/sqlite.ts). Both are synchronous, like the code.

/** A value SQLite accepts as a bound parameter. */
export type SqlValue = string | number | null;

export interface RunResult {
  /** Rows the statement inserted, updated or deleted (SQLite's changes()). */
  changes: number;
}

export interface Statement {
  run(...params: SqlValue[]): RunResult;
  /** The first row, or undefined. */
  get(...params: SqlValue[]): unknown;
  all(...params: SqlValue[]): unknown[];
}

export interface Db {
  /** Runs SQL without parameters. It may hold several statements. */
  exec(sql: string): void;
  prepare(sql: string): Statement;
  /** Runs `fn` atomically: if it throws, none of its writes happen. */
  transaction<T>(fn: () => T): T;
}

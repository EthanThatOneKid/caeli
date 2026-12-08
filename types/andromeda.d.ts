// The parts of Andromeda's runtime that Caeli uses, for type checks only.
// Andromeda itself provides them at run time.

/** A value SQLite accepts as a bound parameter. */
type SqlValue = string | number | bigint | null | Uint8Array;

interface RunResult {
  changes: number;
  lastInsertRowid: number | bigint;
}

interface Statement {
  run(...params: SqlValue[]): RunResult;
  get(...params: SqlValue[]): unknown;
  all(...params: SqlValue[]): unknown[];
}

declare module "andromeda:sqlite" {
  /** Database is Andromeda's built-in SQLite connection. */
  export class Database {
    constructor(path: string);
    exec(sql: string): void;
    prepare(sql: string): Statement;
    close(): void;
  }
}

declare module "andromeda:process" {
  export const env: {
    get(name: string): string | undefined;
  };
  export const args: string[];
  export function exit(code?: number): never;
}

declare module "andromeda:http" {
  export interface ServeOptions {
    port?: number;
    hostname?: string;
  }
  export function serve(
    handler: (request: Request) => Response | Promise<Response>,
    options?: ServeOptions,
  ): Promise<void>;
  export function upgradeWebSocket(request: Request): {
    socket: WebSocket;
    response: Response;
  };
}

declare module "andromeda:fs" {
  /** One entry of a directory listing. */
  export interface DirEntry {
    name: string;
    isFile: boolean;
    isDirectory: boolean;
    isSymlink: boolean;
  }
  export function readDirSync(path: string): DirEntry[];
  export function readTextFileSync(path: string): string;
  export function existsSync(path: string): boolean;
  export function removeSync(path: string): void;
}

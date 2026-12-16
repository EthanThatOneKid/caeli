// Builds the real dependencies from configuration and a database.
import type { Config } from "../config.ts";
import type { Db } from "../db/types.ts";
import type { Deps } from "./deps.ts";
import type { Live } from "./live.ts";

export function createDeps(config: Config, db: Db, live: Live, overrides: Partial<Deps> = {}): Deps {
  return {
    config,
    core: { db, now: Date.now, holdMs: config.sendingHoldMs, trashMs: config.trashMs },
    github: { ...config.github, redirectUri: `${config.origin}/auth/github/callback` },
    live,
    // Wrapped: Workers throw "Illegal invocation" when fetch is called as deps.fetcher().
    fetcher: (input, init) => fetch(input, init),
    ...overrides,
  };
}

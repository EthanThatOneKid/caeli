// Builds the real dependencies from configuration.
import type { Config } from "../config.ts";
import { openDb } from "../db/open.ts";
import type { Deps } from "./deps.ts";
import { LiveHub } from "./live.ts";

export function createDeps(config: Config, overrides: Partial<Deps> = {}): Deps {
  return {
    config,
    core: { db: openDb(config.dbPath), now: Date.now, holdMs: config.sendingHoldMs, trashMs: config.trashMs },
    github: { ...config.github, redirectUri: `${config.origin}/auth/github/callback` },
    live: new LiveHub(),
    fetcher: fetch,
    ...overrides,
  };
}

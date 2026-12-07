// What every part of the server is built from.
import type { Session } from "persei/session.ts";
import type { GithubApp } from "../auth/github.ts";
import type { Config } from "../config.ts";
import type { PersonId } from "../core/types.ts";
import type { Core } from "../core/write.ts";
import type { LiveHub } from "./live.ts";

export interface Deps {
  config: Config;
  core: Core;
  github: GithubApp;
  live: LiveHub;
  /** Swapped out in tests. */
  fetcher: typeof fetch;
  /** No request log (tests). */
  quiet?: boolean;
}

/** Per-request state, set by middleware in build.ts. */
export interface AppState {
  session: Session;
  /** The signed-in person, if any. */
  viewer: PersonId | null;
}

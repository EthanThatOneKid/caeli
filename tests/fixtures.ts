// A fresh in-memory Caeli with a clock tests can move.
import { openDb } from "../src/db/open.ts";
import { connect, createPerson } from "../src/core/people.ts";
import type { PersonId } from "../src/core/types.ts";
import type { Core } from "../src/core/write.ts";

export interface World {
  core: Core;
  /** Moves the clock forward. */
  tick(ms: number): void;
  person(name: string): PersonId;
  /** Makes people contacts of each other. */
  connect(a: PersonId, b: PersonId): void;
}

export const HOLD = 60_000;
export const TRASH = 30 * 24 * 60 * 60 * 1000;

export function world(): World {
  let time = 1_800_000_000_000;
  const core: Core = { db: openDb(":memory:"), now: () => time, holdMs: HOLD, trashMs: TRASH };
  return {
    core,
    tick: (ms) => {
      time += ms;
    },
    person: (name) => createPerson(core.db, core.now, name),
    connect: (a, b) => connect(core.db, core.now, a, b),
  };
}

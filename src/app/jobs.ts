// Background work: tell readers when a sending hold ends, and empty old trash.
//
// Nothing polls. After each request and each run, nextRun() says when work is
// next due (the next hold to end, or the next trash to expire) and the Durable
// Object sets its alarm for then; the alarm calls runJobs(). Between those
// times the object can sleep.
import { purgeExpiredTrash } from "../core/lifecycle.ts";
import { newlyVisible, nextVisibleAt, oldestTrashedAt } from "../core/visible.ts";
import type { Deps } from "./deps.ts";

/** What the jobs need: the data and the live sockets. */
export type JobDeps = Pick<Deps, "core" | "live">;

const ANNOUNCED = "announced_through";

/** Announces thoughts whose hold ended in (from, to]. Returns the new `from`. */
export function announce(deps: JobDeps, from: number, to: number): number {
  for (const { thoughtId, personId } of newlyVisible(deps.core.db, from, to)) {
    deps.live.notify(personId, { type: "thought", id: thoughtId });
  }
  return to;
}

/** Does whatever work is due now: announcements, then trash. */
export function runJobs(deps: JobDeps): void {
  const { db } = deps.core;
  const now = deps.core.now();
  const from = announcedThrough(deps) ?? now;
  const to = announce(deps, from, now);
  db.prepare(`INSERT INTO job_state (name, value) VALUES (?, ?)
    ON CONFLICT (name) DO UPDATE SET value = excluded.value`).run(ANNOUNCED, to);
  purgeExpiredTrash(deps.core);
}

/** When work is next due, or null if nothing is waiting. Never earlier than now. */
export function nextRun(deps: JobDeps): number | null {
  const { db, trashMs } = deps.core;
  const now = deps.core.now();
  const due: number[] = [];
  const from = announcedThrough(deps);
  // A hold that ended since the last announcement is due now.
  const hold = nextVisibleAt(db, from ?? now);
  if (hold !== null) due.push(hold);
  const trashed = oldestTrashedAt(db);
  if (trashed !== null) due.push(trashed + trashMs);
  return due.length ? Math.max(now, Math.min(...due)) : null;
}

/**
 * Starts the "announced through" mark at now, the first time it's needed, so a
 * new database doesn't announce holds that ended before it was watching.
 */
export function startAnnouncing(deps: JobDeps): void {
  if (announcedThrough(deps) !== null) return;
  deps.core.db.prepare("INSERT INTO job_state (name, value) VALUES (?, ?)").run(ANNOUNCED, deps.core.now());
}

function announcedThrough(deps: JobDeps): number | null {
  const row = deps.core.db.prepare("SELECT value FROM job_state WHERE name = ?").get(ANNOUNCED) as
    { value: number } | undefined;
  return row?.value ?? null;
}

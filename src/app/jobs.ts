// Background work: empty old trash, and tell readers when a sending hold ends.
import { purgeExpiredTrash } from "../core/lifecycle.ts";
import { newlyVisible } from "../core/visible.ts";
import type { Deps } from "./deps.ts";

/** Announces thoughts whose hold ended in (from, to]. Returns the new `from`. */
export function announce(deps: Deps, from: number): number {
  const to = deps.core.now();
  for (const { thoughtId, personId } of newlyVisible(deps.core.db, from, to)) {
    deps.live.notify(personId, { type: "thought", id: thoughtId });
  }
  return to;
}

export function startJobs(deps: Deps): () => void {
  let from = deps.core.now();
  const tick = setInterval(() => {
    from = announce(deps, from);
  }, 5_000);
  const purge = setInterval(() => purgeExpiredTrash(deps.core), 60 * 60_000);
  purgeExpiredTrash(deps.core);
  return () => {
    clearInterval(tick);
    clearInterval(purge);
  };
}

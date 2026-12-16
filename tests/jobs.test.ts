// Background work: alarms are set for exactly when a hold ends or trash
// expires, readers are told once, and nothing is announced twice or early.
import { nextRun, runJobs, startAnnouncing } from "../src/app/jobs.ts";
import { deleteThought, removeReader } from "../src/core/lifecycle.ts";
import type { ThoughtId } from "../src/core/types.ts";
import { readVisible } from "../src/core/visible.ts";
import { save } from "../src/core/write.ts";
import { HOLD, TRASH, world } from "./fixtures.ts";
import { assert, assertEquals, test } from "./harness.ts";
import { RecordingLive } from "./live.ts";

function setup() {
  const w = world();
  const live = new RecordingLive();
  const deps = { core: w.core, live };
  startAnnouncing(deps);
  const ana = w.person("Ana"), mia = w.person("Mia");
  w.connect(ana, mia);
  const share = (words: string): ThoughtId => {
    const out = save(w.core, ana, { words, typedBy: "person", to: ["Mia"] });
    assert(out.kind === "written", "saved");
    return out.thought.id;
  };
  return { w, live, deps, ana, mia, share };
}

test("jobs: nothing waiting means no alarm", () => {
  const { deps } = setup();
  assertEquals(nextRun(deps), null);
});

test("jobs: the alarm is set for the moment the hold ends", () => {
  const { w, deps, share } = setup();
  const start = w.core.now();
  share("dinner?");
  assertEquals(nextRun(deps), start + HOLD);
  w.tick(HOLD / 2);
  share("or lunch?");
  assertEquals(nextRun(deps), start + HOLD, "the earlier hold still comes first");
});

test("jobs: a reader is told once, when the hold ends, never before", () => {
  const { w, live, deps, mia, share } = setup();
  const id = share("dinner?");
  w.tick(HOLD - 1);
  runJobs(deps);
  assertEquals(live.for(mia), [], "not during the hold");
  w.tick(1);
  runJobs(deps);
  assertEquals(live.for(mia), [{ type: "thought", id }], "told as it ends");
  runJobs(deps);
  w.tick(HOLD);
  runJobs(deps);
  assertEquals(live.for(mia).length, 1, "never twice");
  assertEquals(nextRun(deps), null, "and nothing else is due");
});

test("jobs: an alarm that fires late still tells everyone whose hold ended", () => {
  const { w, live, deps, mia, share } = setup();
  const first = share("one");
  w.tick(1_000);
  const second = share("two");
  w.tick(HOLD * 5);
  assertEquals(nextRun(deps), w.core.now(), "overdue work is due now");
  runJobs(deps);
  assertEquals(live.for(mia).map((e) => e.id).sort(), [first, second].sort());
});

test("jobs: a database doesn't announce holds that ended before it started watching", () => {
  const w = world();
  const live = new RecordingLive();
  const ana = w.person("Ana"), mia = w.person("Mia");
  w.connect(ana, mia);
  save(w.core, ana, { words: "old news", typedBy: "person", to: ["Mia"] });
  w.tick(HOLD * 2);
  startAnnouncing({ core: w.core, live });
  runJobs({ core: w.core, live });
  assertEquals(live.events, []);
});

test("jobs: a removed reader isn't told", () => {
  const { w, live, deps, ana, mia, share } = setup();
  const id = share("never mind");
  removeReader(w.core, ana, id, mia);
  assertEquals(nextRun(deps), null, "no hold left to wait for");
  w.tick(HOLD);
  runJobs(deps);
  assertEquals(live.for(mia), []);
});

test("jobs: trash is emptied when its time runs out, by the alarm", () => {
  const { w, deps, ana } = setup();
  const out = save(w.core, ana, { words: "to bin", typedBy: "person" });
  assert(out.kind === "written", "saved");
  deleteThought(w.core, ana, out.thought.id);
  const trashedAt = w.core.now();
  assertEquals(nextRun(deps), trashedAt + TRASH);
  w.tick(TRASH - 1);
  runJobs(deps);
  const [kept] = readVisible(w.core.db, ana, w.core.now(), { ids: [out.thought.id], limit: 1 });
  assertEquals(kept?.words, "to bin", "still restorable a moment before");
  w.tick(1);
  runJobs(deps);
  const [gone] = readVisible(w.core.db, ana, w.core.now(), { ids: [out.thought.id], limit: 1 });
  assertEquals([gone?.deleted, gone?.words], [true, null], "deleted for good on time");
  assertEquals(nextRun(deps), null);
});

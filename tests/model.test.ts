// The model check (tests/model-check.ts) on Node's SQLite. A failure prints
// its seed; MODEL_SEED=<n> replays it. MODEL_RUNS and MODEL_STEPS go further.
import { assert, test } from "./harness.ts";
import { checkModel } from "./model-check.ts";
import { memoryDb } from "./sqlite.ts";

const RUNS = Number(process.env.MODEL_RUNS ?? "25");
const STEPS = Number(process.env.MODEL_STEPS ?? "30");

test("model: random histories match the visibility model for everyone", () => {
  const fixed = process.env.MODEL_SEED;
  const seeds = fixed ? [Number(fixed)] : Array.from({ length: RUNS }, (_, i) => 1000 + i);
  assert(seeds.length > 0 && STEPS > 0, "something to check");
  for (const seed of seeds) checkModel(seed, STEPS, memoryDb());
});

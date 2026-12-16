// A fresh in-memory Caeli with a clock tests can move.
import { memoryDb } from "./sqlite.ts";
import { type World, worldOn } from "./world.ts";

export { HOLD, TRASH, type World } from "./world.ts";

export function world(): World {
  return worldOn(memoryDb());
}

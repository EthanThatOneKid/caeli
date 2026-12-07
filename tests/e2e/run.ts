// Entry point for `npm run test:e2e`: the journey on real ports, then cleanup.
import { existsSync, removeSync } from "andromeda:fs";
import { args, exit } from "andromeda:process";
import { runAll } from "../harness.ts";
import { dbPath } from "./journey.test.ts";

const failed = await runAll(args[0] ?? "");
for (const suffix of ["", "-wal", "-shm"]) {
  if (existsSync(dbPath + suffix)) removeSync(dbPath + suffix);
}
// The servers keep listening, so leave explicitly.
exit(failed === 0 ? 0 : 1);

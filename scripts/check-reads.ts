// Fails if any file but src/core/visible.ts reads the tables that hold
// people's words or who receives them. Writes (INSERT, UPDATE, DELETE) are fine,
// and so are migrations, which copy rows between tables and return nothing.
// Run with: node scripts/check-reads.ts
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ALLOWED = "src/core/visible.ts";
const MIGRATIONS = "src/db/migrations.ts";
const TABLES = "thoughts|thought_versions|thought_search|recipients|links";
const READ = new RegExp(String.raw`(?<!\bDELETE\s+)\b(?:FROM|JOIN)\s+(?:${TABLES})\b`, "g");

function* files(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name).replaceAll("\\", "/");
    if (entry.isDirectory()) yield* files(path);
    else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) yield path;
  }
}

const bad: string[] = [];
for (const path of files("src")) {
  if (path === ALLOWED || path === MIGRATIONS) continue;
  readFileSync(path, "utf8").split("\n").forEach((line, i) => {
    if (READ.test(line)) bad.push(`${path}:${i + 1}: ${line.trim()}`);
    READ.lastIndex = 0;
  });
}
if (bad.length) {
  console.error(`Reads of thought tables belong in ${ALLOWED}:\n${bad.join("\n")}`);
  process.exit(1);
}
console.log("read path ok: only visible.ts reads thought tables");

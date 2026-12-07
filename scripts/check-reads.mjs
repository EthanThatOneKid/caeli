// Fails if any file but src/core/visible.ts reads the tables that hold
// people's words or who receives them. Writes (INSERT, UPDATE, DELETE) are fine.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const ALLOWED = "src/core/visible.ts";
const TABLES = "thoughts|thought_versions|thought_search|recipients|links";
const READ = new RegExp(String.raw`(?<!DELETE\s)\b(FROM|JOIN)\s+(${TABLES})\b`, "g");

function* files(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* files(path);
    else if (/\.(ts|tsx)$/.test(name)) yield path.replaceAll("\\", "/");
  }
}

const bad = [];
for (const path of [...files("src"), "server.tsx"]) {
  if (path === ALLOWED) continue;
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

// Fails if any file but src/core/visible.ts reads the tables that hold
// people's words or who receives them. Writes (INSERT, UPDATE, DELETE) are fine.
// Run with: andromeda run scripts/check-reads.ts
import { readDirSync, readTextFileSync } from "andromeda:fs";
import { exit } from "andromeda:process";

const ALLOWED = "src/core/visible.ts";
const TABLES = "thoughts|thought_versions|thought_search|recipients|links";
// Andromeda's regex engine has no lookbehind, so the word before FROM is
// captured and "DELETE FROM" is skipped in code.
const READ = new RegExp(String.raw`(?:(\w+)\s+)?\b(?:FROM|JOIN)\s+(?:${TABLES})\b`, "g");

function readsTable(line: string): boolean {
  for (const match of line.matchAll(READ)) {
    if (match[1]?.toUpperCase() !== "DELETE") return true;
  }
  return false;
}

function* files(dir: string): Generator<string> {
  for (const entry of readDirSync(dir)) {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory) yield* files(path);
    else if (entry.isFile && /\.(ts|tsx)$/.test(entry.name)) yield path;
  }
}

const bad: string[] = [];
for (const path of [...files("src"), "server.tsx"]) {
  if (path === ALLOWED) continue;
  readTextFileSync(path).split("\n").forEach((line, i) => {
    if (readsTable(line)) bad.push(`${path}:${i + 1}: ${line.trim()}`);
  });
}
if (bad.length) {
  console.error(`Reads of thought tables belong in ${ALLOWED}:\n${bad.join("\n")}`);
  exit(1);
}
console.log("read path ok: only visible.ts reads thought tables");

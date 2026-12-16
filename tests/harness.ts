// Caeli's test helpers on top of Vitest. Test files call test() and the
// assert functions below; Vitest finds and runs them (vitest.config.ts).
import { test as vitestTest } from "vitest";

export type TestFn = () => void | Promise<void>;

export function test(name: string, fn: TestFn): void {
  vitestTest(name, fn);
}

export class AssertionError extends Error {}

export function assert(condition: unknown, message = "assertion failed"): asserts condition {
  if (!condition) throw new AssertionError(message);
}

/** JSON with object keys sorted, so key order doesn't matter (SQLite rows vary). */
function stable(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)))
      : v);
}

export function assertEquals<T>(actual: T, expected: T, message = ""): void {
  const a = stable(actual);
  const e = stable(expected);
  if (a !== e) throw new AssertionError(`${message}\n  expected: ${e}\n  actual:   ${a}`.trim());
}

export function assertThrows(fn: () => unknown, includes = ""): void {
  try {
    fn();
  } catch (error) {
    const text = String(error instanceof Error ? error.message : error);
    if (!text.includes(includes)) throw new AssertionError(`threw "${text}", wanted "${includes}"`);
    return;
  }
  throw new AssertionError("expected a throw");
}

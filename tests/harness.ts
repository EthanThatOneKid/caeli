// A small test harness for Andromeda, which has no test runner of its own.

export type TestFn = () => void | Promise<void>;

interface TestCase {
  name: string;
  fn: TestFn;
}

const cases: TestCase[] = [];

export function test(name: string, fn: TestFn): void {
  cases.push({ name, fn });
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

/** Runs every registered case; returns the number that failed. */
export async function runAll(filter = ""): Promise<number> {
  let failed = 0;
  for (const c of cases) {
    if (filter && !c.name.includes(filter)) continue;
    try {
      await c.fn();
      console.log(`ok   ${c.name}`);
    } catch (error) {
      failed++;
      console.log(`FAIL ${c.name}\n     ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  console.log(`\n${cases.length - failed} passed, ${failed} failed`);
  return failed;
}

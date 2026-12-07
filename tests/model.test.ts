// Model check: random sequences of writes, compared after every step against
// tests/model.ts for every person, including a stranger who must never see
// anything. A failure prints its seed; MODEL_SEED=<n> replays it.
import { env } from "andromeda:process";
import { deleteThought, markDone, purgeExpiredTrash, removeReader, restoreThought } from "../src/core/lifecycle.ts";
import { CaeliError, type PersonId, type ThoughtId } from "../src/core/types.ts";
import { readVisible } from "../src/core/visible.ts";
import { edit, reply, save } from "../src/core/write.ts";
import { HOLD, TRASH, world, type World } from "./fixtures.ts";
import { Model, type ModelThought } from "./model.ts";
import { AssertionError, assertEquals, test } from "./harness.ts";

const RUNS = Number(env.get("MODEL_RUNS") ?? "25");
const STEPS = Number(env.get("MODEL_STEPS") ?? "30");

/** Small seeded generator (mulberry32), so a failing run can be replayed. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Run {
  w: World;
  m: Model;
  rand: () => number;
  people: PersonId[];
  names: Map<PersonId, string>;
  stranger: PersonId;
  log: string[];
  words: number;
}

function pick<T>(r: Run, items: T[]): T | undefined {
  return items[Math.floor(r.rand() * items.length)];
}

/** Runs `act`; checks it failed exactly when the model says it should, with that code. */
function expectOutcome(r: Run, label: string, expected: CaeliError["code"] | null, act: () => void): boolean {
  let got: string | null = null;
  try {
    act();
  } catch (error) {
    if (!(error instanceof CaeliError)) throw error;
    got = error.code;
  }
  r.log.push(`${label} -> ${got ?? "ok"}`);
  if (got !== expected) throw new AssertionError(`${label}: expected ${expected ?? "ok"}, got ${got ?? "ok"}`);
  return got === null;
}

function opSave(r: Run): void {
  const author = pick(r, r.people)!;
  const to = r.people.filter((p) => p !== author && r.rand() < 0.6);
  const words = `w${++r.words}`;
  const now = r.w.core.now();
  let id = "" as ThoughtId;
  expectOutcome(r, `save ${r.names.get(author)} -> [${to.map((p) => r.names.get(p))}]`, null, () => {
    const out = save(r.w.core, author, { words, typedBy: "person", to: to.map((p) => r.names.get(p)!) });
    if (out.kind === "written") id = out.thought.id;
  });
  const recipients = new Map(to.map((p) => [p, { visibleAt: now + HOLD, removed: false, doneVersion: null }]));
  r.m.thoughts.set(id, { id, author, root: id, words: [words], trashedAt: null, purged: false, recipients });
}

function opReply(r: Run): void {
  const author = pick(r, [...r.people, r.stranger])!;
  // Mostly reply to something they can read; sometimes try one they can't.
  const all = [...r.m.thoughts.values()];
  const readable = all.filter((t) => r.m.canSee(author, t, r.w.core.now()));
  const parent = pick(r, readable.length && r.rand() < 0.8 ? readable : all);
  if (!parent) return;
  const ok = r.m.canSee(author, parent, r.w.core.now()) && !parent.purged;
  const words = `w${++r.words}`;
  const now = r.w.core.now();
  let id = "" as ThoughtId;
  const done = expectOutcome(r, `reply ${r.names.get(author)} to ${parent.id}`, ok ? null : "not_found", () => {
    const out = reply(r.w.core, author, { replyTo: parent.id, words, typedBy: "person" });
    if (out.kind === "written") id = out.thought.id;
  });
  if (!done) return;
  const readers = r.m.readers(r.m.get(parent.root)).filter((p) => p !== author);
  const recipients = new Map(readers.map((p) => [p, { visibleAt: now + HOLD, removed: false, doneVersion: null }]));
  r.m.thoughts.set(id, { id, author, root: parent.root, words: [words], trashedAt: null, purged: false, recipients });
}

/** The error an author-only change gets, or null when it's allowed. */
function ownership(r: Run, viewer: PersonId, t: ModelThought): "not_found" | null {
  return t.author === viewer ? null : "not_found";
}

function opEdit(r: Run, viewer: PersonId, t: ModelThought): void {
  const words = `w${++r.words}`;
  const code = ownership(r, viewer, t) ?? (t.trashedAt !== null || t.purged ? "invalid" : null);
  if (expectOutcome(r, `edit ${r.names.get(viewer)} ${t.id}`, code, () => {
    edit(r.w.core, viewer, { id: t.id, words, typedBy: "person" });
  })) t.words.push(words);
}

function opDelete(r: Run, viewer: PersonId, t: ModelThought): void {
  const forGood = r.rand() < 0.25;
  const now = r.w.core.now();
  const code = ownership(r, viewer, t) ?? (t.purged ? "not_found" : null);
  const held = r.m.held(t, now);
  if (!expectOutcome(r, `delete${forGood ? " for good" : ""} ${r.names.get(viewer)} ${t.id}`, code, () => {
    deleteThought(r.w.core, viewer, t.id, forGood);
  })) return;
  if (forGood || held) {
    t.purged = true;
    t.trashedAt ??= now;
    if (held) for (const rec of t.recipients.values()) rec.removed = true;
  } else t.trashedAt ??= now;
}

function opRestore(r: Run, viewer: PersonId, t: ModelThought): void {
  const code = ownership(r, viewer, t) ?? (t.purged ? "not_found" : t.trashedAt === null ? "invalid" : null);
  if (expectOutcome(r, `restore ${r.names.get(viewer)} ${t.id}`, code, () => {
    restoreThought(r.w.core, viewer, t.id);
  })) t.trashedAt = null;
}

function opRemoveReader(r: Run, viewer: PersonId, t: ModelThought): void {
  // Mostly someone actually reading it; sometimes anyone.
  const live = [...t.recipients].filter(([, x]) => !x.removed).map(([p]) => p);
  const reader = pick(r, live.length && r.rand() < 0.8 ? live : r.people.filter((p) => p !== t.author))!;
  const rec = t.recipients.get(reader);
  const ok = t.author === viewer && t.root === t.id && rec !== undefined && !rec.removed;
  if (expectOutcome(r, `remove ${r.names.get(reader)} from ${t.id} by ${r.names.get(viewer)}`, ok ? null : "not_found", () => {
    removeReader(r.w.core, viewer, t.id, reader);
  }) && rec) rec.removed = true;
}

function opDone(r: Run, viewer: PersonId, t: ModelThought): void {
  const ok = r.m.canSee(viewer, t, r.w.core.now()) && t.author !== viewer;
  const result = markDone(r.w.core, viewer, [t.id]);
  r.log.push(`done ${r.names.get(viewer)} ${t.id} -> ${result.done.length}`);
  assertEquals(result.done, ok ? [t.id] : [], "markDone");
  const rec = t.recipients.get(viewer);
  if (ok && rec) rec.doneVersion = t.words.length;
}

function opTime(r: Run): void {
  // HOLD - 1 and 1 land right before and right at a hold ending.
  const ms = pick(r, [1, HOLD - 1, HOLD / 2, HOLD, HOLD, 2 * HOLD, TRASH - 1, TRASH + 1])!;
  r.w.tick(ms);
  const cutoff = r.w.core.now() - TRASH;
  const expired = [...r.m.thoughts.values()].filter((t) => !t.purged && t.trashedAt !== null && t.trashedAt <= cutoff);
  const purged = purgeExpiredTrash(r.w.core);
  r.log.push(`tick ${ms} -> purged ${purged}`);
  assertEquals(purged, expired.length, "purged count");
  for (const t of expired) t.purged = true;
}

function step(r: Run): void {
  const roll = r.rand();
  if (roll < 0.2) return opSave(r);
  if (roll < 0.4) return opReply(r);
  if (roll < 0.55) return opTime(r);
  const t = pick(r, [...r.m.thoughts.values()]);
  if (!t) return opSave(r);
  // Mostly the author acts on their own thought; sometimes someone else tries.
  const viewer = r.rand() < 0.7 ? t.author : pick(r, [...r.people, r.stranger])!;
  const ops = [opEdit, opDelete, opRestore, opRemoveReader, opDone];
  pick(r, ops)!(r, viewer, t);
}

function compare(r: Run): void {
  const { db, now } = r.w.core;
  const at = now();
  for (const viewer of [...r.people, r.stranger]) {
    const who = r.names.get(viewer);
    const ids = (filter: Parameters<typeof readVisible>[3]) =>
      readVisible(db, viewer, at, filter).map((t) => t.id).sort();
    assertEquals(ids({ limit: 200 }), r.m.list(viewer, at), `${who}'s list`);
    assertEquals(ids({ trash: true, limit: 200 }), r.m.trash(viewer), `${who}'s trash`);
    assertEquals(ids({ waiting: true, limit: 200 }), r.m.waiting(viewer, at), `${who}'s waiting`);
    for (const t of r.m.thoughts.values()) {
      const [view] = readVisible(db, viewer, at, { ids: [t.id], limit: 1 });
      if (!r.m.canSee(viewer, t, at)) {
        assertEquals(view?.id ?? null, null, `${who} must not see ${t.id}`);
        continue;
      }
      const got = view && { words: view.words, deleted: view.deleted, readers: view.readers.map((p) => p.id).sort() };
      assertEquals(got ?? null, r.m.seen(viewer, t), `${who} sees ${t.id}`);
      if (t.root === t.id) {
        const thread = [...r.m.thoughts.values()].filter((x) => x.root === t.id && r.m.canSee(viewer, x, at));
        assertEquals(ids({ rootId: t.id, limit: 200 }), thread.map((x) => x.id).sort(), `${who}'s thread ${t.id}`);
      }
    }
  }
}

function newRun(seed: number): Run {
  const w = world();
  const names = new Map<PersonId, string>();
  const people = ["Ana", "Ben", "Cal"].map((n) => {
    const id = w.person(n);
    names.set(id, n);
    return id;
  });
  for (const a of people) for (const b of people) if (a < b) w.connect(a, b);
  const stranger = w.person("Zed");
  names.set(stranger, "Zed");
  return { w, m: new Model(), rand: rng(seed), people, names, stranger, log: [], words: 0 };
}

test("model: random histories match the visibility model for everyone", () => {
  const fixed = env.get("MODEL_SEED");
  const seeds = fixed ? [Number(fixed)] : Array.from({ length: RUNS }, (_, i) => 1000 + i);
  for (const seed of seeds) {
    const r = newRun(seed);
    try {
      for (let i = 0; i < STEPS; i++) {
        step(r);
        compare(r);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new AssertionError(`seed ${seed} (MODEL_SEED=${seed}), last steps:\n  ${r.log.slice(-8).join("\n  ")}\n${message}`);
    }
  }
});

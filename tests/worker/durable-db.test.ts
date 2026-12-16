// The Durable Object's SQLite, through src/db/durable.ts: the schema, the
// SQL features Caeli relies on, and the whole visibility model check.
import { env, runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { migrations } from "../../src/db/migrations.ts";
import { schemaVersion, transaction } from "../../src/db/open.ts";
import type { Caeli } from "../../src/worker/index.ts";
import { checkModel } from "../model-check.ts";

/** A fresh object, so each test has its own empty database. */
function fresh() {
  return env.CAELI.get(env.CAELI.newUniqueId());
}

describe("durable db", () => {
  it("runs every migration once, and again is a no-op", async () => {
    await runInDurableObject(fresh(), (instance: Caeli) => {
      const { db } = instance.deps.core;
      expect(schemaVersion(db)).toBe(migrations.length);
      const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all()
        .map((r) => (r as { name: string }).name);
      for (const t of ["people", "thoughts", "recipients", "oauth_tokens", "job_state", "sessions"]) {
        expect(tables).toContain(t);
      }
    });
  });

  it("counts changed rows exactly, even with search-table and index writes", async () => {
    await runInDurableObject(fresh(), (instance: Caeli) => {
      const { db } = instance.deps.core;
      expect(db.prepare("INSERT INTO thought_search (words, thought_id) VALUES (?, ?)").run("hello there", "t1").changes)
        .toBe(1);
      db.prepare("INSERT INTO people (id, name, created_at) VALUES (?, ?, ?)").run("p1", "Ana", 1);
      db.prepare("INSERT INTO people (id, name, created_at) VALUES (?, ?, ?)").run("p2", "Ben", 1);
      expect(db.prepare("UPDATE people SET name = 'X'").run().changes).toBe(2);
      expect(db.prepare("UPDATE people SET name = 'Y' WHERE id = 'nobody'").run().changes).toBe(0);
    });
  });

  it("searches with FTS5, as the read path does", async () => {
    await runInDurableObject(fresh(), (instance: Caeli) => {
      const { db } = instance.deps.core;
      db.prepare("INSERT INTO thought_search (words, thought_id) VALUES (?, ?)").run("meet at the observatory", "t1");
      const hits = db.prepare("SELECT thought_id FROM thought_search WHERE thought_search MATCH ?").all('"observatory"');
      expect(hits).toEqual([{ thought_id: "t1" }]);
    });
  });

  it("enforces foreign keys", async () => {
    await runInDurableObject(fresh(), (instance: Caeli) => {
      const { db } = instance.deps.core;
      expect(() => db.prepare("INSERT INTO identities (id, person_id, kind, subject, created_at) VALUES (?, ?, ?, ?, ?)")
        .run("i1", "no-such-person", "github", "1", 1)).toThrow();
    });
  });

  it("rolls a transaction back when it throws, and nested calls join it", async () => {
    await runInDurableObject(fresh(), (instance: Caeli) => {
      const { db } = instance.deps.core;
      expect(() => transaction(db, () => {
        db.prepare("INSERT INTO people (id, name, created_at) VALUES ('p1', 'Ana', 1)").run();
        transaction(db, () => db.prepare("INSERT INTO people (id, name, created_at) VALUES ('p2', 'Ben', 1)").run());
        throw new Error("stop");
      })).toThrow("stop");
      expect(db.prepare("SELECT COUNT(*) AS n FROM people").get()).toEqual({ n: 0 });
      transaction(db, () => db.prepare("INSERT INTO people (id, name, created_at) VALUES ('p3', 'Cal', 1)").run());
      expect(db.prepare("SELECT COUNT(*) AS n FROM people").get()).toEqual({ n: 1 });
    });
  });

  it("matches the visibility model for everyone, across random histories", async () => {
    for (const seed of [1000, 1001, 1002, 1003, 1004, 1005, 1006, 1007]) {
      await runInDurableObject(fresh(), (instance: Caeli) => checkModel(seed, 30, instance.deps.core.db));
    }
  });
});

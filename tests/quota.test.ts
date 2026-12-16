// The free plan counts every row read and written, per day, and fails
// requests past the limit. These check that ordinary traffic stays cheap:
// sessions are written only when they matter, background-work lookups and
// search edits touch only the rows they need (tests/worker/durable-db.test.ts
// counts the rows workerd reads), and the rate limiter's key
// can't be dodged by rotating IPv6 addresses.
import { signValue } from "persei/cookies.ts";
import type { AppContext } from "../src/app/build.ts";
import { buildApp, clientKey, ipv6Prefix64 } from "../src/app/build.ts";
import { createDeps } from "../src/app/create.ts";
import { loadConfig } from "../src/config.ts";
import { RecordingLive } from "./live.ts";
import { SessionTable } from "../src/app/sessions.ts";
import { purge } from "../src/core/lifecycle.ts";
import type { ThoughtId } from "../src/core/types.ts";
import { readVisible } from "../src/core/visible.ts";
import { edit, save } from "../src/core/write.ts";
import { migrate, schemaVersion } from "../src/db/open.ts";
import { migrations } from "../src/db/migrations.ts";
import type { Db } from "../src/db/types.ts";
import { pruneUnused, register, UNUSED_CLIENT_MS } from "../src/oauth/clients.ts";
import { httpsRedirect } from "../src/worker/https.ts";
import { world } from "./fixtures.ts";
import { assert, assertEquals, test } from "./harness.ts";
import { emptyDb, memoryDb } from "./sqlite.ts";

const DAY = 24 * 60 * 60;
const rows = (db: Db) => db.prepare("SELECT id, data, expires_at FROM sessions ORDER BY id").all();

test("sessions: an empty one is never saved", async () => {
  const db = memoryDb();
  const store = new SessionTable(db);
  await store.set("visitor", {}, 30 * DAY);
  assertEquals(rows(db), []);
  assertEquals(await store.get("visitor"), undefined);
});

test("sessions: saved when something is in it, rewritten only when it changes", async () => {
  const db = memoryDb();
  const store = new SessionTable(db);
  await store.set("s", { personId: "p1" }, 30 * DAY);
  assertEquals(await store.get("s"), { personId: "p1" });
  const [first] = rows(db) as { expires_at: number }[];
  await new Promise((r) => setTimeout(r, 5));
  await store.set("s", { personId: "p1" }, 30 * DAY);
  assertEquals((rows(db)[0] as { expires_at: number }).expires_at, first!.expires_at, "unchanged: not rewritten");
  await store.set("s", { personId: "p2" }, 30 * DAY);
  assertEquals(await store.get("s"), { personId: "p2" });
  assertEquals((rows(db)[0] as { expires_at: number }).expires_at, first!.expires_at, "changed: same expiry as its cookie");
  await store.set("s", {}, 30 * DAY);
  assertEquals(await store.get("s"), {}, "emptied: kept, so the change sticks");
  await store.destroy("s");
  assertEquals(rows(db), []);
});

test("sessions: an expired one reads as missing and is swept", async () => {
  const db = memoryDb();
  const store = new SessionTable(db);
  await store.set("old", { personId: "p1" }, 30 * DAY);
  db.prepare("UPDATE sessions SET expires_at = ?").run(Date.now() - 1);
  assertEquals(await store.get("old"), undefined);
  await store.set("old", {}, 30 * DAY);
  assertEquals(rows(db), []);
});

test("rate-limit key: CF-Connecting-IP, and one bucket per IPv6 /64", () => {
  const key = (ip?: string) =>
    clientKey({ req: new Request("https://x/", { headers: ip ? { "cf-connecting-ip": ip } : {} }) } as AppContext);
  assertEquals(key(), "local");
  assertEquals(key("203.0.113.9"), "203.0.113.9");
  assertEquals(key("2001:db8:aa:bb:1:2:3:4"), "2001:db8:aa:bb");
  assertEquals(key("2001:0db8:00aa:00bb:ffff::1"), "2001:db8:aa:bb");
  assertEquals(key("2001:db8::1"), "2001:db8:0:0");
  assertEquals(key("2001:DB8:0:0::9"), key("2001:db8::ffff:1"));
  assertEquals(key("::ffff:198.51.100.7"), "198.51.100.7");
  assertEquals(ipv6Prefix64("::1"), "0:0:0:0");
  assertEquals(ipv6Prefix64("fe80::1%eth0"), "fe80:0:0:0");
});

test("https: production redirects plain HTTP, keeping path, query and method", () => {
  const res = httpsRedirect(new Request("http://caeli.etok.me/t/abc?x=1", { method: "POST" }), true);
  assertEquals(res?.status, 308);
  assertEquals(res?.headers.get("location"), "https://caeli.etok.me/t/abc?x=1");
  assertEquals(httpsRedirect(new Request("https://caeli.etok.me/"), true), null);
  assertEquals(httpsRedirect(new Request("http://localhost:8787/"), false), null);
});

test("background work: the trash lookups skip thoughts already deleted for good", () => {
  const db = memoryDb();
  for (const sql of [
    "SELECT MIN(trashed_at) AS at FROM thoughts WHERE trashed_at IS NOT NULL AND purged_at IS NULL",
    "SELECT id FROM thoughts WHERE trashed_at IS NOT NULL AND trashed_at <= 1 AND purged_at IS NULL",
  ]) {
    const plan = JSON.stringify(db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all());
    assert(plan.includes("thoughts_in_trash"), `${sql}\n${plan}`);
  }
  const visible = JSON.stringify(db.prepare(`EXPLAIN QUERY PLAN SELECT MIN(visible_at) FROM recipients
    WHERE removed_at IS NULL AND visible_at > 1`).all());
  assert(visible.includes("recipients_visible"), visible);
});

test("search: edits and deletes change the thought's own row", () => {
  const w = world();
  const ana = w.person("Ana");
  const found = (text: string) => readVisible(w.core.db, ana, w.core.now(), { text, limit: 50 }).map((t) => t.id);
  const a = save(w.core, ana, { words: "pancake breakfast", typedBy: "person" });
  const b = save(w.core, ana, { words: "pancake supper", typedBy: "person" });
  assert(a.kind === "written" && b.kind === "written");
  const [idA, idB] = [a.thought.id, b.thought.id];
  assertEquals(found("pancake").sort(), [idA, idB].sort());
  edit(w.core, ana, { id: idA, words: "waffle breakfast", typedBy: "person" });
  assertEquals(found("pancake"), [idB]);
  assertEquals(found("waffle"), [idA]);
  purge(w.core, idB);
  assertEquals(found("pancake"), []);
  const count = w.core.db.prepare("SELECT COUNT(*) AS n FROM thought_search").get() as { n: number };
  assertEquals(count.n, 1);
});

test("migration 3 moves existing search rows to their thoughts' rowids", () => {
  const db = emptyDb();
  db.exec("CREATE TABLE schema_version (version INTEGER NOT NULL); INSERT INTO schema_version VALUES (2)");
  db.exec(migrations[0]!);
  db.exec(migrations[1]!);
  db.exec(`INSERT INTO people (id, name, created_at) VALUES ('p', 'Ana', 1);
    INSERT INTO thoughts (id, author_id, root_id, created_at) VALUES ('t1', 'p', 't1', 1), ('t2', 'p', 't2', 1);
    INSERT INTO thought_search (words, thought_id) VALUES ('second thought', 't2'), ('first thought', 't1');`);
  migrate(db);
  assertEquals(schemaVersion(db), migrations.length);
  const moved = db.prepare(`SELECT s.rowid = t.rowid AS same, s.thought_id FROM thought_search s
    JOIN thoughts t ON t.id = s.thought_id ORDER BY s.thought_id`).all();
  assertEquals(moved, [{ same: 1, thought_id: "t1" }, { same: 1, thought_id: "t2" }]);
  const hit = db.prepare("SELECT thought_id FROM thought_search WHERE thought_search MATCH 'second'").all();
  assertEquals(hit, [{ thought_id: "t2" as ThoughtId }]);
});

test("registered clients no one connected with are dropped after a day", () => {
  const w = world();
  const ana = w.person("Ana");
  const now = () => w.core.now();
  const unused = register(w.core.db, now, { client_name: "Spam", redirect_uris: ["https://example.com/cb"] });
  w.core.db.prepare(`INSERT INTO oauth_clients (client_id, kind, name, redirect_uris, created_at, refreshed_at)
    VALUES ('https://x.example/meta', 'metadata', 'X', '[]', ?, ?)`).run(now(), now());
  const used = register(w.core.db, now, { client_name: "Claude", redirect_uris: ["https://example.com/cb"] });
  w.core.db.prepare(`INSERT INTO oauth_grants (id, client_id, person_id, resource, scope, created_at)
    VALUES ('g', ?, ?, 'r', 's', ?)`).run(used.clientId, ana, now());
  assertEquals(pruneUnused(w.core.db, now, true), 0, "a fresh client may still be connecting");
  w.tick(UNUSED_CLIENT_MS + 1);
  assertEquals(pruneUnused(w.core.db, now, true), 2, "registered and metadata clients alike");
  const left = w.core.db.prepare("SELECT client_id FROM oauth_clients ORDER BY client_id").all();
  assertEquals(left, [{ client_id: used.clientId }]);
  assert(unused.clientId !== used.clientId);
});

test("production cookies are __Host-, so a sibling subdomain can't plant one", async () => {
  const env: Record<string, string> = {
    APP_ENV: "production", PUBLIC_ORIGIN: "https://caeli.example", OWNER_GITHUB_LOGIN: "owner",
    SESSION_SECRET: "s".repeat(32), GITHUB_CLIENT_ID: "id", GITHUB_CLIENT_SECRET: "secret",
  };
  const deps = createDeps(loadConfig((n) => env[n]), memoryDb(), new RecordingLive(), { quiet: true });
  const app = buildApp(deps);
  const res = await app.fetch(new Request("https://caeli.example/auth/github"));
  const cookie = res.headers.get("set-cookie") ?? "";
  assert(cookie.startsWith("__Host-caeli_sign_in="), cookie);
  assert(/; Secure/i.test(cookie) && /; Path=\//i.test(cookie) && !/Domain=/i.test(cookie), cookie);
  // A signed value made for another purpose (a session id) doesn't pass as a pending sign-in.
  const sid = await signValue("not-a-pending-sign-in", env.SESSION_SECRET!);
  const back = await app.fetch(new Request("https://caeli.example/auth/github/callback?code=x&state=y", {
    headers: { cookie: `__Host-caeli_sign_in=${sid}` },
  }));
  assertEquals(back.headers.get("location"), "/sign-in?m=expired");
});

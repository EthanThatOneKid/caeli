// The Worker and its Durable Object in workerd: routing into the object, the
// rate limiter's client key, GitHub sign-in (to the fake in vitest.config.ts),
// a real live WebSocket, and the alarm that tells a reader a hold has ended.
// (SELF skips the static-assets router; tests/e2e covers /assets.)
import { env, evictDurableObject, runDurableObjectAlarm, runInDurableObject, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { Caeli } from "../../src/worker/index.ts";
import { OBJECT_NAME } from "../../src/worker/object-name.ts";
import { type Browser, browser, ORIGIN } from "../browser.ts";

/** SENDING_HOLD_MS in vitest.config.ts. */
const HOLD_MS = 300;
const worker = (req: Request) => SELF.fetch(req);
const stub = () => env.CAELI.get(env.CAELI.idFromName(OBJECT_NAME));

/** Signs in through Caeli's real GitHub flow; the fake GitHub takes the login as the code. */
async function signIn(b: Browser, login: string): Promise<Response> {
  const start = await b.get("/auth/github");
  const to = new URL(start.headers.get("location") ?? "about:blank");
  expect(to.host).toBe("github.com");
  return b.get(`/auth/github/callback?code=${login}&state=${to.searchParams.get("state") ?? ""}`);
}

describe("worker", () => {
  it("answers /healthz from the Durable Object, with security headers", async () => {
    const res = await SELF.fetch(`${ORIGIN}/healthz`);
    expect(await res.json()).toEqual({ ok: true });
    expect(res.headers.get("x-frame-options")).toBe("DENY");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect((await SELF.fetch(`${ORIGIN}/no-such-page`)).status).toBe(404);
  });

  it("rate-limits by CF-Connecting-IP, which headers a client sets can't dodge", async () => {
    const hit = (i: number, ip: string) => SELF.fetch(`${ORIGIN}/sign-in`, {
      headers: { "cf-connecting-ip": ip, "fly-client-ip": `10.0.0.${i}`, "x-forwarded-for": `10.1.0.${i}` },
    });
    for (let i = 0; i < 30; i++) {
      const res = await hit(i, "203.0.113.9");
      expect(res.status, `request ${i + 1}`).toBe(200);
      await res.arrayBuffer();
    }
    const limited = await hit(99, "203.0.113.9");
    expect(limited.status).toBe(429);
    await limited.arrayBuffer();
    const other = await hit(0, "203.0.113.10");
    expect(other.status).toBe(200);
    await other.arrayBuffer();
  });

  it("writes nothing for a signed-out sign-in start, invite or authorization request", async () => {
    const count = () => runInDurableObject(stub(), (i: Caeli) => i.deps.core.db.prepare(
      "SELECT (SELECT COUNT(*) FROM sessions) AS s, (SELECT COUNT(*) FROM oauth_clients WHERE kind = 'metadata') AS c",
    ).get());
    const before = await count();
    const client = encodeURIComponent("https://client.example/meta.json");
    const authorize = `/oauth/authorize?client_id=${client}&redirect_uri=${encodeURIComponent("https://client.example/cb")}`
      + `&response_type=code&code_challenge=${"a".repeat(43)}&code_challenge_method=S256&state=s`;
    for (const path of ["/auth/github", `/invite/${"a".repeat(43)}`, authorize]) {
      const res = await SELF.fetch(`${ORIGIN}${path}`, { redirect: "manual" });
      if (path === authorize) expect([res.status, res.headers.get("location")]).toEqual([302, "/sign-in"]);
      await res.arrayBuffer();
    }
    const post = await SELF.fetch(`${ORIGIN}/oauth/authorize`, {
      method: "POST", redirect: "manual",
      headers: { origin: ORIGIN, "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ query: authorize.split("?")[1]!, decision: "allow" }),
    });
    expect(post.status).toBe(302);
    await post.arrayBuffer();
    expect(await count()).toEqual(before);

    // workerd has no redirect: "error"; a metadata document behind a redirect is still refused.
    const movedClient = encodeURIComponent("https://client.example/moved.json");
    const moved = await SELF.fetch(`${ORIGIN}${authorize.replace(client, movedClient)}`);
    expect(moved.status).toBe(400);
    expect(await moved.text()).toContain("metadata document didn");
  });

  it("writes no session for visitors, assistants or health checks", async () => {
    const sessions = () =>
      runInDurableObject(stub(), (i: Caeli) => i.deps.core.db.prepare("SELECT COUNT(*) AS n FROM sessions").get());
    const before = await sessions();
    for (let i = 0; i < 10; i++) await (await SELF.fetch(`${ORIGIN}/healthz`)).arrayBuffer();
    await (await SELF.fetch(`${ORIGIN}/sign-in`)).arrayBuffer();
    const json = { "content-type": "application/json" };
    await (await SELF.fetch(`${ORIGIN}/mcp`, { method: "POST", body: "{}", headers: json })).arrayBuffer();
    expect(await sessions()).toEqual(before);
    const tables = await runInDurableObject(stub(), (i: Caeli) =>
      i.deps.core.db.prepare("SELECT name FROM sqlite_master WHERE name LIKE '%rate%'").all());
    expect(tables).toEqual([]);
  });

  it("caps client registrations site-wide, however many addresses send them, across restarts", async () => {
    const register = (i: number) => SELF.fetch(`${ORIGIN}/oauth/register`, {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": `198.51.${Math.floor(i / 250)}.${i % 250}` },
      body: JSON.stringify({ client_name: "Bot", redirect_uris: ["https://example.com/cb"] }),
    });
    for (let i = 0; i < 100; i++) {
      if (i === 50) await evictDurableObject(stub(), { webSockets: "close" });
      const res = await register(i);
      expect(res.status, `registration ${i + 1}`).toBe(201);
      await res.arrayBuffer();
    }
    await evictDurableObject(stub(), { webSockets: "close" });
    const over = await register(100);
    expect(over.status).toBe(429);
    await over.arrayBuffer();
    // Everything else still works.
    const health = await SELF.fetch(`${ORIGIN}/healthz`);
    expect(health.status).toBe(200);
    await health.arrayBuffer();
  });

  it("refuses a live socket without a session", async () => {
    const res = await SELF.fetch(`${ORIGIN}/live`, { headers: { upgrade: "websocket" } });
    expect(res.status).toBe(401);
    expect(res.webSocket).toBeNull();
    await res.arrayBuffer();
  });

  it("signs in with GitHub, shares, and tells the reader over a live socket when the hold ends", async () => {
    const ana = browser(worker);
    expect((await signIn(ana, "ana")).status).toBe(302);
    expect(await (await ana.get("/people")).text()).toContain("Ana Example");

    const stranger = browser(worker);
    expect(await (await signIn(stranger, "cal")).text()).toContain("invite-only");

    await ana.post("/people/invite");
    const link = (await (await ana.get("/people")).text()).match(/\/invite\/([A-Za-z0-9_-]+)/)?.[1];
    expect(link).toBeTruthy();
    const ben = browser(worker);
    await (await ben.get(`/invite/${link}`)).arrayBuffer();
    await (await signIn(ben, "ben")).arrayBuffer();
    const benId = (await (await ana.get("/write")).text()).match(/name="to" value="([0-9a-z]{16})"/)?.[1];
    expect(benId).toBeTruthy();

    // Another site, even a sibling subdomain Ben's cookie reaches, can't open it.
    const foreign = await ben.send("/live", { headers: { upgrade: "websocket", origin: "https://evil.etok.me" } });
    expect(foreign.status).toBe(403);
    expect(foreign.webSocket).toBeNull();
    await foreign.arrayBuffer();

    // Ben's page opens its live socket, through the Worker into the object.
    const upgrade = await ben.send("/live", { headers: { upgrade: "websocket", origin: ORIGIN } });
    expect(upgrade.status).toBe(101);
    const socket = upgrade.webSocket!;
    socket.accept();
    const events: string[] = [];
    socket.addEventListener("message", (e) => {
      events.push(String(e.data));
    });

    const saved = await ana.post("/write", {
      words: "[TEST] meet at the observatory", share: "people", to: benId!, confirm: "1",
    });
    expect(saved.status).toBe(302);
    const thoughtId = saved.headers.get("location")?.match(/\/t\/([0-9a-z]{16})/)?.[1];
    expect(thoughtId).toBeTruthy();

    // The alarm is set for exactly when the hold ends.
    const alarm = await runInDurableObject(stub(), async (_instance: Caeli, state) => state.storage.getAlarm());
    expect(alarm).not.toBeNull();
    expect(alarm! - Date.now()).toBeLessThanOrEqual(HOLD_MS);

    const waitingBefore = await (await ben.get("/")).text();
    expect(waitingBefore).not.toContain("observatory");

    // The alarm fires on its own when the hold ends, and tells Ben's page.
    await waitFor(() => events.length > 0, HOLD_MS + 5_000);
    expect(events.map((e) => JSON.parse(e))).toEqual([{ type: "thought", id: thoughtId }]);
    expect(await (await ben.get("/")).text()).toContain("observatory");

    // Nothing else is due, so no alarm is left set.
    const after = await runInDurableObject(stub(), async (_instance: Caeli, state) => state.storage.getAlarm());
    expect(after).toBeNull();
    socket.close();
  });

  it("runs a due alarm, then sets none when nothing is waiting", async () => {
    // Far enough ahead that it can't fire on its own before runDurableObjectAlarm runs it.
    await runInDurableObject(stub(), async (_instance: Caeli, state) => state.storage.setAlarm(Date.now() + 60_000));
    expect(await runDurableObjectAlarm(stub())).toBe(true);
    const next = await runInDurableObject(stub(), async (_instance: Caeli, state) => state.storage.getAlarm());
    expect(next).toBeNull();
  });

  it("keeps its data and schema when the object is evicted and starts again", async () => {
    const ana = browser(worker);
    await (await signIn(ana, "ana")).arrayBuffer();
    await evictDurableObject(stub(), { webSockets: "close" });
    // A new instance runs the constructor (and migrate) again on the same storage.
    const res = await ana.get("/people");
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("Ana Example");
  });
});

async function waitFor(check: () => boolean, ms: number): Promise<void> {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

// The core loop, end to end, on the production bundle over real sockets: two
// people sign in through (a fake) GitHub, become contacts by invite, connect
// assistants over OAuth, and share, reply and remove through MCP. Holds are
// real, the alarm that ends them fires on its own, and Ben's page hears about
// it on a real WebSocket. Then the server restarts on the same storage.
// Steps run in order and share state.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll } from "vitest";
import type { PersonId } from "../../src/core/types.ts";
import { type Browser, browser } from "../browser.ts";
import { assert, assertEquals, test } from "../harness.ts";
import { call, connectAssistant, http, refresh, rpc, tokensFrom, type Tokens } from "./client.ts";
import { type Caeli, freePort, HOLD_MS, sleep, startCaeli } from "./stack.ts";

interface Journey {
  caeli: Caeli;
  ana: Browser;
  ben: Browser;
  anaTokens: Tokens;
  benTokens: Tokens;
  benId: PersonId;
  benSocket: WebSocket;
  benEvents: string[];
  sharedId: string;
  replyId: string;
}

const j = {} as Journey;
const persistDir = mkdtempSync(join(tmpdir(), "caeli-e2e-"));
const servers: Caeli[] = [];

afterAll(async () => {
  j.benSocket?.close();
  for (const s of servers) await s.mf.dispose();
  rmSync(persistDir, { recursive: true, force: true });
});

/** A person's browser on the network: real fetch, with cookies, from Caeli's own origin. */
function personBrowser(c: Caeli): Browser {
  return browser((req) => fetch(req), c.base);
}

/** The real sign-in: Caeli redirects to GitHub, then trades the code with the fake. */
async function signIn(b: Browser, login: string): Promise<Response> {
  const start = await b.get("/auth/github");
  const to = new URL(start.headers.get("location") ?? "about:blank");
  assertEquals(to.host, "github.com", "sign-in goes to GitHub");
  return b.get(`/auth/github/callback?code=${login}&state=${to.searchParams.get("state") ?? ""}`);
}

async function until(what: string, check: () => Promise<boolean> | boolean, ms = HOLD_MS + 8_000): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check()) return;
    await sleep(100);
  }
  throw new Error(`timed out waiting for ${what}`);
}

const items = (r: { structuredContent: Record<string, unknown> }) =>
  (r.structuredContent.items ?? []) as { id: string; words: string | null; author: { name: string } }[];

test("e2e: the production bundle starts on a real port", async () => {
  const port = await freePort();
  j.caeli = await startCaeli(port, `http://127.0.0.1:${port}`, persistDir);
  servers.push(j.caeli);
  const res = await http(j.caeli.base, "/healthz");
  assertEquals(await res.json(), { ok: true });
  assertEquals(res.headers.get("x-frame-options"), "DENY");
});

test("e2e: static assets are served from public/, before the Worker", async () => {
  const css = await http(j.caeli.base, "/assets/app.css");
  assertEquals([css.status, css.headers.get("cache-control"), css.headers.get("x-content-type-options")],
    [200, "public, max-age=3600", "nosniff"]);
  assert((css.headers.get("content-type") ?? "").startsWith("text/css"), "css is css");
  assertEquals(css.headers.get("x-frame-options"), "DENY");
  assert((css.headers.get("content-security-policy") ?? "").includes("default-src 'none'"), "assets get a CSP");
  const text = await css.text();
  const fonts = text.match(/\/assets\/fonts\/[\w-]+\.woff2/g) ?? [];
  assert(fonts.length > 0, "the stylesheet loads the serif");
  for (const url of fonts) {
    const font = await http(j.caeli.base, url);
    assertEquals([font.status, font.headers.get("content-type")], [200, "font/woff2"], url);
    await font.arrayBuffer();
  }
  for (const path of ["/assets/live.js", "/assets/time.js", "/assets/favicon.svg", "/assets/logo.svg"]) {
    const res = await http(j.caeli.base, path);
    assertEquals(res.status, 200, path);
    await res.arrayBuffer();
  }
  const missing = await http(j.caeli.base, "/assets/missing.css");
  assertEquals(missing.status, 404, "a missing asset falls through to the app's 404");
  await missing.arrayBuffer();
  const headersFile = await http(j.caeli.base, "/_headers");
  assertEquals(headersFile.status, 404, "_headers configures assets; it isn't one");
  await headersFile.arrayBuffer();
});

test("e2e: the connector is discoverable and locked without a token", async () => {
  const prm = await (await http(j.caeli.base, "/.well-known/oauth-protected-resource/mcp")).json() as Record<string, unknown>;
  assertEquals(prm.resource, `${j.caeli.origin}/mcp`);
  const as = await (await http(j.caeli.base, "/.well-known/oauth-authorization-server")).json() as Record<string, unknown>;
  assertEquals(as.issuer, j.caeli.origin);
  const locked = await rpc(j.caeli.base, "not-a-token", "tools/list");
  assertEquals(locked.status, 401);
  assert((locked.headers.get("www-authenticate") ?? "").includes("resource_metadata="), "401 points to metadata");
});

test("e2e: the live socket refuses someone not signed in", async () => {
  const ws = new WebSocket(`${j.caeli.base.replace("http", "ws")}/live`);
  const outcome = await new Promise<string>((resolve) => {
    ws.onopen = () => resolve("open");
    ws.onerror = () => resolve("refused");
    ws.onclose = () => resolve("refused");
    setTimeout(() => resolve("timeout"), 3_000);
  });
  ws.close();
  assertEquals(outcome, "refused", "a socket without a session never opens");
});

test("e2e: the owner signs up through GitHub; a stranger is turned away", async () => {
  j.ana = personBrowser(j.caeli);
  const signedIn = await signIn(j.ana, "ana");
  assertEquals(signedIn.status, 302);
  assert((await (await j.ana.get("/people")).text()).includes("Ana Example"), "Ana's name came from GitHub");
  const cal = personBrowser(j.caeli);
  assert((await (await signIn(cal, "cal")).text()).includes("invite-only"), "no invite, no account");
});

test("e2e: a form posted from another site is refused", async () => {
  const res = await j.ana.post("/people/invite", {}, "https://evil.example");
  assertEquals(res.status, 403);
  await res.arrayBuffer();
});

test("e2e: an invite makes Ben Ana's contact", async () => {
  await (await j.ana.post("/people/invite")).arrayBuffer();
  const link = (await (await j.ana.get("/people")).text()).match(/\/invite\/([A-Za-z0-9_-]+)/)?.[1];
  assert(link, "invite link shown once");
  j.ben = personBrowser(j.caeli);
  await (await j.ben.get(`/invite/${link}`)).arrayBuffer();
  await (await signIn(j.ben, "ben")).arrayBuffer();
  assert((await (await j.ben.get("/people")).text()).includes("Ana Example"), "Ben has Ana as a contact");
});

test("e2e: each connects an assistant over OAuth and sees 10 tools", async () => {
  j.anaTokens = await connectAssistant(j.caeli.base, j.caeli.origin, j.ana, "Ana's e2e assistant");
  j.benTokens = await connectAssistant(j.caeli.base, j.caeli.origin, j.ben, "Ben's e2e assistant");
  const init = await rpc(j.caeli.base, j.anaTokens.access, "initialize", {
    protocolVersion: "2026-07-28", capabilities: {}, clientInfo: { name: "e2e", version: "1" },
  });
  assertEquals(init.status, 200);
  await init.arrayBuffer();
  const list = await (await rpc(j.caeli.base, j.anaTokens.access, "tools/list")).json() as { result: { tools: unknown[] } };
  assertEquals(list.result.tools.length, 10);
  const me = await call(j.caeli.base, j.benTokens.access, "get_me");
  j.benId = (me.structuredContent.me as { id: PersonId }).id;
});

test("e2e: Ben's page opens its live socket with his session", async () => {
  j.benEvents = [];
  j.benSocket = new WebSocket(`${j.caeli.base.replace("http", "ws")}/live`, {
    headers: { cookie: j.ben.cookie(), origin: j.caeli.base },
  } as unknown as string[]);
  j.benSocket.onmessage = (e) => {
    j.benEvents.push(String(e.data));
  };
  await new Promise<void>((resolve, reject) => {
    j.benSocket.onopen = () => resolve();
    j.benSocket.onerror = () => reject(new Error("Ben's live socket didn't open"));
  });
});

test("e2e: a share waits for its preview, then reaches Ben only after the hold", async () => {
  const share = { words: "[TEST] e2e: meet at the observatory", typed_by: "person", to: ["Ben"] };
  const preview = await call(j.caeli.base, j.anaTokens.access, "save_thought", { ...share, confirmed: false });
  assertEquals(items(await call(j.caeli.base, j.anaTokens.access, "find_thoughts", { mine: true })).length, 0);
  assert(JSON.stringify(preview.structuredContent).includes("Ben"), "the preview names Ben");
  const saved = await call(j.caeli.base, j.anaTokens.access, "save_thought", { ...share, confirmed: true });
  j.sharedId = (saved.structuredContent.thought as { id: string }).id;
  assertEquals(items(await call(j.caeli.base, j.benTokens.access, "whats_new")).length, 0, "held");
  // The alarm set for the end of the hold fires by itself and tells Ben's page.
  await until("Ben's live event", () =>
    j.benEvents.some((e) => (JSON.parse(e) as { type: string; id: string }).id === j.sharedId));
  const news = items(await call(j.caeli.base, j.benTokens.access, "whats_new"));
  assertEquals(news.map((t) => [t.id, t.words, t.author.name]), [[j.sharedId, share.words, "Ana Example"]]);
});

test("e2e: Ben's reply reaches Ana; marking done clears his list", async () => {
  const sent = await call(j.caeli.base, j.benTokens.access, "reply", {
    reply_to: j.sharedId, words: "[TEST] e2e: see you there", typed_by: "person", confirmed: true,
  });
  j.replyId = (sent.structuredContent.thought as { id: string }).id;
  await until("Ana sees the reply", async () =>
    items(await call(j.caeli.base, j.anaTokens.access, "whats_new")).some((t) => t.id === j.replyId));
  await call(j.caeli.base, j.benTokens.access, "mark_done", { ids: [j.sharedId], confirmed: true });
  assertEquals(items(await call(j.caeli.base, j.benTokens.access, "whats_new")).length, 0);
});

test("e2e: removing Ben takes the whole thread away from him", async () => {
  const res = await j.ana.post(`/t/${j.sharedId}/remove-reader`, { person: j.benId });
  assertEquals(res.status, 302);
  const read = await call(j.caeli.base, j.benTokens.access, "read_thought", { id: j.sharedId });
  assertEquals(read.structuredContent.error, "not_found", "Ben can't read Ana's thought");
  // He keeps his own reply, but no longer sees what it answered.
  const own = await call(j.caeli.base, j.benTokens.access, "read_thought", { id: j.replyId });
  assert(!JSON.stringify(own.structuredContent).includes("observatory"), "his own reply shows none of Ana's words");
  assertEquals(items(await call(j.caeli.base, j.benTokens.access, "find_thoughts", { text: "observatory" })).length, 0);
});

test("e2e: restarted on the same storage, it keeps people, thoughts and tokens", async () => {
  j.benSocket.close();
  await j.caeli.mf.dispose();
  servers.splice(servers.indexOf(j.caeli), 1);
  const again = await startCaeli(await freePort(), j.caeli.origin, persistDir);
  servers.push(again);
  const mine = items(await call(again.base, j.anaTokens.access, "find_thoughts", { mine: true }));
  assert(mine.some((t) => t.id === j.sharedId), "Ana's thought survived");
  const rotated = await tokensFrom(await refresh(again.base, again.origin, j.anaTokens), j.anaTokens.clientId);
  assertEquals((await refresh(again.base, again.origin, j.anaTokens)).status, 400, "an old refresh token is refused");
  assertEquals((await rpc(again.base, rotated.access, "tools/list")).status, 401, "reusing it revoked the grant");
});

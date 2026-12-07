// The core loop, end to end over real sockets: two people sign in through
// (a fake) GitHub, become contacts by invite, connect assistants over OAuth,
// and share, reply and remove through MCP, with real holds and real jobs.
// Steps run in order and share state.
import type { PersonId } from "../../src/core/types.ts";
import { assert, assertEquals, test } from "../harness.ts";
import { browser, type Browser } from "../http.ts";
import { call, connectAssistant, http, refresh, rpc, tokensFrom, type Tokens } from "./client.ts";
import { type Caeli, e2eConfig, HOLD_MS, sleep, startCaeli, startFakeGithub } from "./stack.ts";

const ACCOUNTS = [
  { id: 101, login: "ana", name: "Ana Example" },
  { id: 102, login: "ben", name: "Ben Example" },
  { id: 103, login: "cal", name: "Cal Example" },
];

interface Journey {
  github: string;
  caeli: Caeli;
  origin: string;
  ana: Browser;
  ben: Browser;
  anaTokens: Tokens;
  benTokens: Tokens;
  benId: PersonId;
  benEvents: string[];
  sharedId: string;
  replyId: string;
}

const j = {} as Journey;
const port = 20_000 + Math.floor(Math.random() * 9_000);
export const dbPath = `/tmp/caeli-e2e-${port}.sqlite`;

function personBrowser(c: Caeli): Browser {
  return browser((req) => c.app.fetch(req), c.deps.config.origin);
}

/** The real sign-in: Caeli redirects to GitHub, then trades the code with the fake over the network. */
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
    await sleep(200);
  }
  throw new Error(`timed out waiting for ${what}`);
}

const items = (r: { structuredContent: Record<string, unknown> }) =>
  (r.structuredContent.items ?? []) as { id: string; words: string | null; author: { name: string } }[];

test("e2e: Caeli and a fake GitHub start on real ports", async () => {
  j.github = startFakeGithub(port + 1, ACCOUNTS);
  j.caeli = await startCaeli(e2eConfig(port, dbPath), port, j.github);
  j.origin = j.caeli.deps.config.origin;
  const res = await http(j.caeli.base, "/healthz");
  assertEquals(await res.json(), { ok: true });
  assertEquals(res.headers.get("x-frame-options"), "DENY");
});

test("e2e: the connector is discoverable and locked without a token", async () => {
  const prm = await (await http(j.caeli.base, "/.well-known/oauth-protected-resource/mcp")).json() as Record<string, unknown>;
  assertEquals(prm.resource, `${j.origin}/mcp`);
  const as = await (await http(j.caeli.base, "/.well-known/oauth-authorization-server")).json() as Record<string, unknown>;
  assertEquals(as.issuer, j.origin);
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
  assert(outcome !== "open", "a socket without a session never opens");
});

test("e2e: the owner signs up through GitHub; a stranger is turned away", async () => {
  j.ana = personBrowser(j.caeli);
  const signedIn = await signIn(j.ana, "ana");
  assertEquals(signedIn.status, 302);
  assert((await (await j.ana.get("/people")).text()).includes("Ana Example"), "Ana's name came from GitHub");
  const cal = personBrowser(j.caeli);
  assert((await (await signIn(cal, "cal")).text()).includes("invite-only"), "no invite, no account");
});

test("e2e: an invite makes Ben Ana's contact", async () => {
  await j.ana.post("/people/invite");
  const link = (await (await j.ana.get("/people")).text()).match(/\/invite\/([A-Za-z0-9_-]+)/)?.[1];
  assert(link, "invite link shown once");
  j.ben = personBrowser(j.caeli);
  await j.ben.get(`/invite/${link}`);
  await signIn(j.ben, "ben");
  assert((await (await j.ben.get("/people")).text()).includes("Ana Example"), "Ben has Ana as a contact");
});

test("e2e: each connects an assistant over OAuth and sees 10 tools", async () => {
  j.anaTokens = await connectAssistant(j.caeli.base, j.origin, j.ana, "Ana's e2e assistant");
  j.benTokens = await connectAssistant(j.caeli.base, j.origin, j.ben, "Ben's e2e assistant");
  const init = await rpc(j.caeli.base, j.anaTokens.access, "initialize", {
    protocolVersion: "2026-07-28", capabilities: {}, clientInfo: { name: "e2e", version: "1" },
  });
  assertEquals(init.status, 200);
  const list = await (await rpc(j.caeli.base, j.anaTokens.access, "tools/list")).json() as { result: { tools: unknown[] } };
  assertEquals(list.result.tools.length, 10);
  const me = await call(j.caeli.base, j.benTokens.access, "get_me");
  j.benId = (me.structuredContent.me as { id: PersonId }).id;
});

test("e2e: a share waits for its preview, then reaches Ben only after the hold", async () => {
  j.benEvents = [];
  j.caeli.deps.live.add(j.benId, { readyState: 1, send: (data) => j.benEvents.push(data) });
  const share = { words: "[TEST] e2e: meet at the observatory", typed_by: "person", to: ["Ben"] };
  const preview = await call(j.caeli.base, j.anaTokens.access, "save_thought", { ...share, confirmed: false });
  assertEquals(items(await call(j.caeli.base, j.anaTokens.access, "find_thoughts", { mine: true })).length, 0);
  assert(JSON.stringify(preview.structuredContent).includes("Ben"), "the preview names Ben");
  const saved = await call(j.caeli.base, j.anaTokens.access, "save_thought", { ...share, confirmed: true });
  j.sharedId = (saved.structuredContent.thought as { id: string }).id;
  assertEquals(items(await call(j.caeli.base, j.benTokens.access, "whats_new")).length, 0, "held");
  await until("Ben's live event", () => j.benEvents.some((e) => e.includes(j.sharedId)));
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

test("e2e: a second server on the same database keeps people, thoughts and tokens", async () => {
  j.caeli.stopJobs();
  const again = await startCaeli(j.caeli.deps.config, port + 2, j.github);
  const mine = items(await call(again.base, j.anaTokens.access, "find_thoughts", { mine: true }));
  assert(mine.some((t) => t.id === j.sharedId), "Ana's thought survived");
  const rotated = await tokensFrom(await refresh(again.base, j.origin, j.anaTokens), j.anaTokens.clientId);
  assertEquals((await refresh(again.base, j.origin, j.anaTokens)).status, 400, "an old refresh token is refused");
  assertEquals((await rpc(again.base, rotated.access, "tools/list")).status, 401, "reusing it revoked the grant");
  again.stopJobs();
});

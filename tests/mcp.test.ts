import { HOLD } from "./fixtures.ts";
import { type Browser, ORIGIN, server, type TestServer } from "./http.ts";
import { assert, assertEquals, test } from "./harness.ts";

const OWNER = { id: 1, login: "owner", name: "Owner" };
const MIA = { id: 2, login: "mia", name: "Mia" };
const REDIRECT = "https://assistant.example/callback";
const VERIFIER = "v".repeat(43) + "erifier-that-is-long-enough";

async function challengeOf(verifier: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  let binary = "";
  for (const b of digest) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function json(res: Response): Promise<Record<string, unknown>> {
  return await res.json() as Record<string, unknown>;
}

function form(b: Browser, path: string, body: Record<string, string>): Promise<Response> {
  return b.send(path, { method: "POST", body: new URLSearchParams(body) });
}

/** Registers a client, signs `browser` in through consent, and returns tokens. */
async function connect(s: TestServer, browser: Browser, scope = "thoughts.read thoughts.write") {
  const reg = await json(await browser.send("/oauth/register", {
    method: "POST", body: JSON.stringify({ client_name: "Test Assistant", redirect_uris: [REDIRECT] }),
  }));
  const clientId = String(reg.client_id);
  const q = new URLSearchParams({
    response_type: "code", client_id: clientId, redirect_uri: REDIRECT, state: "st8",
    code_challenge: await challengeOf(VERIFIER), code_challenge_method: "S256", resource: `${ORIGIN}/mcp`, scope,
  });
  const consent = await (await browser.get(`/oauth/authorize?${q}`)).text();
  assert(consent.includes("Let Test Assistant use your Caeli?"), "consent names the app");
  assert(consent.includes("assistant.example"), "consent names the redirect host");
  const approved = await browser.post("/oauth/authorize", { query: q.toString(), decision: "allow" });
  const back = new URL(approved.headers.get("location") ?? "");
  assertEquals(back.searchParams.get("state"), "st8");
  assertEquals(back.searchParams.get("iss"), ORIGIN);
  const tokens = await json(await form(browser, "/oauth/token", {
    grant_type: "authorization_code", code: back.searchParams.get("code") ?? "", redirect_uri: REDIRECT,
    client_id: clientId, code_verifier: VERIFIER, resource: `${ORIGIN}/mcp`,
  }));
  assert(typeof tokens.access_token === "string", `got tokens: ${JSON.stringify(tokens)}`);
  return { clientId, access: String(tokens.access_token), refresh: String(tokens.refresh_token) };
}

let rpcId = 0;
async function rpc(b: Browser, token: string, method: string, params: Record<string, unknown> = {}) {
  const res = await b.send("/mcp", {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
  });
  return { status: res.status, body: res.status === 200 ? await json(res) : {}, res };
}

async function call(b: Browser, token: string, name: string, args: Record<string, unknown>) {
  const { body } = await rpc(b, token, "tools/call", { name, arguments: args });
  const result = body.result as { structuredContent: Record<string, unknown>; isError?: boolean; content: { text: string }[] };
  return result;
}

async function pair() {
  const s = server();
  const owner = s.browser();
  await owner.signIn(s, OWNER);
  await owner.post("/people/invite");
  const token = (await (await owner.get("/people")).text()).match(/\/invite\/([A-Za-z0-9_-]+)/)?.[1] ?? "";
  const mia = s.browser();
  await mia.get(`/invite/${token}`);
  await mia.signIn(s, MIA);
  return { s, owner, mia };
}

test("mcp: metadata says where to sign in", async () => {
  const s = server();
  const b = s.browser();
  const prm = await json(await b.get("/.well-known/oauth-protected-resource/mcp"));
  assertEquals(prm.resource, `${ORIGIN}/mcp`);
  assertEquals(prm.authorization_servers, [ORIGIN]);
  const as = await json(await b.get("/.well-known/oauth-authorization-server"));
  assertEquals(as.issuer, ORIGIN);
  assertEquals(as.code_challenge_methods_supported, ["S256"]);
  assertEquals(as.client_id_metadata_document_supported, true);
  const res = await b.send("/mcp", { method: "POST", body: "{}" });
  assertEquals(res.status, 401);
  assert((res.headers.get("www-authenticate") ?? "").includes("resource_metadata="), "challenge points to metadata");
});

test("mcp: sign-in, tools, and sharing with a preview first", async () => {
  const { s, owner, mia } = await pair();
  const o = await connect(s, owner);
  const init = await rpc(owner, o.access, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } });
  assertEquals((init.body.result as { protocolVersion: string }).protocolVersion, "2025-06-18");
  const list = await rpc(owner, o.access, "tools/list");
  assertEquals((list.body.result as { tools: unknown[] }).tools.length, 10);

  const me = await call(owner, o.access, "get_me", {});
  assertEquals((me.structuredContent.contacts as { name: string }[]).map((c) => c.name), ["Mia"]);

  const preview = await call(owner, o.access, "save_thought", { words: "dinner at 7?", typed_by: "person", to: ["Mia"], confirmed: false });
  assertEquals(preview.structuredContent.preview, true);
  assert(preview.content[0]?.text.includes("Mia would read it"), preview.content[0]?.text ?? "");

  const saved = await call(owner, o.access, "save_thought", { words: "dinner at 7?", typed_by: "person", to: ["Mia"], confirmed: true });
  assert(String(saved.structuredContent.summary).startsWith("Sharing with Mia"), String(saved.structuredContent.summary));
  const id = (saved.structuredContent.thought as { id: string }).id;

  const m = await connect(s, mia);
  assertEquals((await call(mia, m.access, "whats_new", {})).structuredContent.items, []);
  s.tick(HOLD);
  const news = await call(mia, m.access, "whats_new", {});
  assertEquals((news.structuredContent.items as { words: string }[]).map((t) => t.words), ["dinner at 7?"]);

  const done = await call(mia, m.access, "mark_done", { ids: [id], confirmed: true });
  assertEquals(done.structuredContent.summary, "Owner will see you've read it.");
  assertEquals((await call(mia, m.access, "whats_new", {})).structuredContent.items, []);
});

test("mcp: a private thought by the person saves without asking", async () => {
  const { s, owner } = await pair();
  const o = await connect(s, owner);
  const saved = await call(owner, o.access, "save_thought", { words: "note", typed_by: "person", confirmed: false });
  assertEquals(saved.structuredContent.summary, "Saved. Only you can read it.");
  const drafted = await call(owner, o.access, "save_thought", { words: "a summary", typed_by: "assistant", confirmed: false });
  assertEquals(drafted.structuredContent.preview, true);
});

test("mcp: unknown and ambiguous names save nothing", async () => {
  const { s, owner } = await pair();
  const o = await connect(s, owner);
  const res = await call(owner, o.access, "save_thought", { words: "x", typed_by: "person", to: ["Zed"], confirmed: true });
  assertEquals(res.isError, true);
  assert(res.content[0]?.text.includes("isn't one of your contacts"), res.content[0]?.text ?? "");
});

test("mcp: read-only access can't write", async () => {
  const { s, owner } = await pair();
  const o = await connect(s, owner, "thoughts.read");
  const list = await rpc(owner, o.access, "tools/list");
  assertEquals((list.body.result as { tools: unknown[] }).tools.length, 4);
  const res = await rpc(owner, o.access, "tools/call", { name: "save_thought", arguments: { words: "x", typed_by: "person", confirmed: true } });
  assertEquals(res.status, 403);
  assert((res.res.headers.get("www-authenticate") ?? "").includes("insufficient_scope"), "says why");
});

test("mcp: refresh tokens rotate, and reuse revokes everything", async () => {
  const { s, owner } = await pair();
  const o = await connect(s, owner);
  const next = await json(await form(owner, "/oauth/token", { grant_type: "refresh_token", refresh_token: o.refresh, client_id: o.clientId }));
  assert(typeof next.access_token === "string", "rotated");
  const reuse = await form(owner, "/oauth/token", { grant_type: "refresh_token", refresh_token: o.refresh, client_id: o.clientId });
  assertEquals(reuse.status, 400);
  assertEquals((await rpc(owner, String(next.access_token), "ping")).status, 401);
});

test("mcp: a wrong code verifier gets no tokens", async () => {
  const { s, owner } = await pair();
  const reg = await json(await owner.send("/oauth/register", { method: "POST", body: JSON.stringify({ redirect_uris: [REDIRECT] }) }));
  const q = new URLSearchParams({
    response_type: "code", client_id: String(reg.client_id), redirect_uri: REDIRECT, state: "s",
    code_challenge: await challengeOf(VERIFIER), code_challenge_method: "S256",
  });
  const back = new URL((await owner.post("/oauth/authorize", { query: q.toString(), decision: "allow" })).headers.get("location") ?? "");
  const res = await form(owner, "/oauth/token", {
    grant_type: "authorization_code", code: back.searchParams.get("code") ?? "", redirect_uri: REDIRECT,
    client_id: String(reg.client_id), code_verifier: "x".repeat(50),
  });
  assertEquals(res.status, 400);
  assertEquals((await json(res)).error, "invalid_grant");
});

test("mcp: an unregistered redirect is refused without redirecting", async () => {
  const { s, owner } = await pair();
  const reg = await json(await owner.send("/oauth/register", { method: "POST", body: JSON.stringify({ redirect_uris: [REDIRECT] }) }));
  const res = await owner.get(`/oauth/authorize?client_id=${reg.client_id}&redirect_uri=https://evil.example/cb&response_type=code`);
  assertEquals(res.status, 400);
  assertEquals(res.headers.get("location"), null);
});

test("mcp: a client can be its metadata document URL", async () => {
  const { s, owner } = await pair();
  const clientId = "https://assistant.example/client.json";
  s.web.set(clientId, { client_id: clientId, client_name: "Doc Client", redirect_uris: [REDIRECT] });
  const q = new URLSearchParams({
    response_type: "code", client_id: clientId, redirect_uri: REDIRECT, state: "s",
    code_challenge: await challengeOf(VERIFIER), code_challenge_method: "S256", resource: `${ORIGIN}/mcp`,
  });
  assert((await (await owner.get(`/oauth/authorize?${q}`)).text()).includes("Let Doc Client use your Caeli?"), "named from the document");
  const local = new URLSearchParams({ ...Object.fromEntries(q), client_id: "https://127.0.0.1/client.json" });
  assertEquals((await owner.get(`/oauth/authorize?${local}`)).status, 400);
});

test("mcp: a local app may sign in on any port of its loopback redirect", async () => {
  const { s, owner } = await pair();
  // Claude Code's own client document lists loopback redirects without a port.
  const clientId = "https://claude.ai/oauth/claude-code-client-metadata";
  s.web.set(clientId, { client_id: clientId, client_name: "Claude Code", redirect_uris: ["http://localhost/callback", "http://127.0.0.1/callback"] });
  const redirect = "http://localhost:46021/callback";
  const q = new URLSearchParams({
    response_type: "code", client_id: clientId, redirect_uri: redirect, state: "s",
    code_challenge: await challengeOf(VERIFIER), code_challenge_method: "S256", resource: `${ORIGIN}/mcp`,
  });
  assert((await (await owner.get(`/oauth/authorize?${q}`)).text()).includes("Let Claude Code use your Caeli?"), "consent");
  const approved = await owner.post("/oauth/authorize", { query: q.toString(), decision: "allow" });
  const back = new URL(approved.headers.get("location") ?? "");
  assertEquals(back.origin + back.pathname, redirect, "back to the port it asked for");
  const tokens = await json(await form(owner, "/oauth/token", {
    grant_type: "authorization_code", code: back.searchParams.get("code") ?? "", redirect_uri: redirect,
    client_id: clientId, code_verifier: VERIFIER, resource: `${ORIGIN}/mcp`,
  }));
  assert(typeof tokens.access_token === "string", `got tokens: ${JSON.stringify(tokens)}`);
  for (const other of ["http://localhost:46021/other", "http://[::1]:46021/callback", "https://localhost:46021/callback", "http://localhost.evil.example:46021/callback"]) {
    const bad = new URLSearchParams({ ...Object.fromEntries(q), redirect_uri: other });
    assertEquals((await owner.get(`/oauth/authorize?${bad}`)).status, 400, `${other} is refused`);
  }
});

test("mcp: disconnecting on the web ends access", async () => {
  const { s, owner } = await pair();
  const o = await connect(s, owner);
  const page = await (await owner.get("/connect")).text();
  assert(page.includes("Test Assistant"), "listed");
  const grant = page.match(/name="grant" value="([a-z0-9]+)"/)?.[1] ?? "";
  await owner.post("/connect/disconnect", { grant });
  assertEquals((await rpc(owner, o.access, "ping")).status, 401);
});

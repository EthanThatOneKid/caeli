// What an assistant does, over real HTTP: register, finish OAuth with PKCE,
// call MCP tools, refresh and revoke. A person's browser steps (consent) go
// through the in-memory browser instead, because Andromeda's fetch won't send
// Origin or Cookie headers, which Caeli's forms require.
import type { Browser } from "../http.ts";
import { assert } from "../harness.ts";

export const REDIRECT = "http://127.0.0.1:9/callback";

export interface Tokens {
  clientId: string;
  access: string;
  refresh: string;
}

/** A tool call's result, as MCP returns it. */
export interface ToolResult {
  isError?: boolean;
  structuredContent: Record<string, unknown>;
  content: { type: string; text: string }[];
}

export function http(base: string, path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${base}${path}`, { ...init, credentials: "omit", signal: AbortSignal.timeout(10_000) });
}

export async function challengeOf(verifier: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  let binary = "";
  for (const b of digest) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function formPost(base: string, path: string, body: Record<string, string>): Promise<Response> {
  return http(base, path, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body).toString(),
  });
}

async function tokensFrom(res: Response, clientId: string): Promise<Tokens> {
  const body = await res.json() as Record<string, unknown>;
  assert(res.status === 200 && typeof body.access_token === "string", `token response ${res.status}: ${JSON.stringify(body)}`);
  return { clientId, access: String(body.access_token), refresh: String(body.refresh_token) };
}

/** Registers over the network, approves in `person`'s browser, trades the code over the network. */
export async function connectAssistant(base: string, origin: string, person: Browser, name: string): Promise<Tokens> {
  const reg = await http(base, "/oauth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ client_name: name, redirect_uris: [REDIRECT] }),
  });
  assert(reg.status === 201 || reg.status === 200, `register ${reg.status}`);
  const clientId = String((await reg.json() as Record<string, unknown>).client_id);
  const verifier = crypto.randomUUID() + crypto.randomUUID();
  const query = new URLSearchParams({
    response_type: "code", client_id: clientId, redirect_uri: REDIRECT, state: "e2e",
    code_challenge: await challengeOf(verifier), code_challenge_method: "S256",
    resource: `${origin}/mcp`, scope: "thoughts.read thoughts.write",
  });
  const consent = await (await person.get(`/oauth/authorize?${query}`)).text();
  assert(consent.includes(name), "consent page names the assistant");
  const approved = await person.post("/oauth/authorize", { query: query.toString(), decision: "allow" });
  const back = new URL(approved.headers.get("location") ?? "about:blank");
  assert(back.searchParams.get("state") === "e2e", `consent redirect: ${back}`);
  return tokensFrom(await formPost(base, "/oauth/token", {
    grant_type: "authorization_code", code: back.searchParams.get("code") ?? "", redirect_uri: REDIRECT,
    client_id: clientId, code_verifier: verifier, resource: `${origin}/mcp`,
  }), clientId);
}

export async function refresh(base: string, origin: string, t: Tokens): Promise<Response> {
  return formPost(base, "/oauth/token", {
    grant_type: "refresh_token", refresh_token: t.refresh, client_id: t.clientId, resource: `${origin}/mcp`,
  });
}

export { tokensFrom };

let rpcId = 0;

export async function rpc(base: string, token: string, method: string, params: Record<string, unknown> = {}): Promise<Response> {
  return http(base, "/mcp", {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
  });
}

export async function call(base: string, token: string, name: string, args: Record<string, unknown> = {}): Promise<ToolResult> {
  const res = await rpc(base, token, "tools/call", { name, arguments: args });
  assert(res.status === 200, `${name}: HTTP ${res.status}`);
  const body = await res.json() as { result?: ToolResult; error?: unknown };
  assert(body.result, `${name}: ${JSON.stringify(body.error)}`);
  return body.result;
}

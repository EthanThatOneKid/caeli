// Caeli as its own OAuth authorization server for the MCP connector.
// Checked against the MCP authorization spec, version 2026-07-28.
import type { App } from "persei/app.ts";
import { formBody } from "../app/body.ts";
import type { AppContext } from "../app/build.ts";
import type { AppState, Deps } from "../app/deps.ts";
import { mcpResource } from "../config.ts";
import type { PersonId } from "../core/types.ts";
import { Page, page } from "../web/layout.tsx";
import { updatePending } from "../web/pending-sign-in.ts";
import {
  OAuthError, onlyLocal, pkceMatches, redirectAllowed, register, registeredSince, REGISTRATIONS_PER_HOUR, resolveClient,
} from "./clients.ts";
import { createGrant, issueCode, issueTokens, redeemCode, revokeToken, rotate, SCOPES } from "./store.ts";

/** What /oauth/authorize was asked, once checked. */
interface AuthRequest {
  clientId: string;
  clientName: string;
  redirectUri: string;
  state: string | null;
  challenge: string;
  resource: string;
  scope: string;
  localOnly: boolean;
}

export function mountOAuth(app: App<AppState>, deps: Deps): void {
  const { config, core } = deps;
  const origin = config.origin;
  const resource = mcpResource(config);

  const resourceMetadata = (ctx: AppContext) =>
    ctx.json({
      resource,
      authorization_servers: [origin],
      scopes_supported: SCOPES,
      bearer_methods_supported: ["header"],
      resource_name: "Caeli",
      resource_documentation: `${origin}/connect`,
    });
  app.get("/.well-known/oauth-protected-resource", resourceMetadata);
  app.get("/.well-known/oauth-protected-resource/mcp", resourceMetadata);
  app.get("/.well-known/oauth-authorization-server", (ctx) =>
    ctx.json({
      issuer: origin,
      authorization_endpoint: `${origin}/oauth/authorize`,
      token_endpoint: `${origin}/oauth/token`,
      registration_endpoint: `${origin}/oauth/register`,
      revocation_endpoint: `${origin}/oauth/revoke`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      revocation_endpoint_auth_methods_supported: ["none"],
      scopes_supported: SCOPES,
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true,
      service_documentation: `${origin}/connect`,
    }));

  /** Checks an authorization request. Problems with the client or redirect show a page; others redirect. */
  async function check(q: URLSearchParams, remember: boolean): Promise<AuthRequest | Response> {
    const clientId = q.get("client_id") ?? "";
    const redirectUri = q.get("redirect_uri") ?? "";
    const client = await resolveClient(core.db, core.now, clientId, deps.fetcher, remember);
    if (!redirectAllowed(client, redirectUri)) throw new OAuthError("invalid_request", "That redirect URI isn't registered for this app.");
    const state = q.get("state");
    const fail = (error: string, description: string) => redirectWith(redirectUri, { error, error_description: description, state, iss: origin });
    if (q.get("response_type") !== "code") return fail("unsupported_response_type", "Only response_type=code.");
    const challenge = q.get("code_challenge") ?? "";
    if (q.get("code_challenge_method") !== "S256" || !/^[A-Za-z0-9_-]{43}$/.test(challenge)) {
      return fail("invalid_request", "PKCE with S256 is required.");
    }
    const asked = q.get("resource");
    if (asked !== null && !sameResource(asked, resource, origin)) return fail("invalid_target", "Unknown resource.");
    const requested = (q.get("scope") ?? SCOPES.join(" ")).split(" ").filter(Boolean);
    const scope = requested.filter((s) => (SCOPES as readonly string[]).includes(s));
    if (!scope.length) return fail("invalid_scope", `Scopes: ${SCOPES.join(", ")}.`);
    return {
      clientId, clientName: client.name, redirectUri, state, challenge, resource, scope: scope.join(" "),
      localOnly: onlyLocal(client),
    };
  }

  app.get("/oauth/authorize", async (ctx) => {
    let req: AuthRequest | Response;
    try {
      // Signed out, a client's metadata is checked but not stored: anyone can send this.
      req = await check(ctx.query, ctx.state.viewer !== null);
    } catch (error) {
      if (error instanceof OAuthError) return page(ctx, <AuthError message={error.message} />, 400);
      throw error;
    }
    if (req instanceof Response) return req;
    if (!ctx.state.viewer) {
      await updatePending(ctx, deps.config.sessionSecret, deps.config.production, {
        returnTo: `/oauth/authorize?${ctx.query}`,
      });
      return ctx.redirect("/sign-in");
    }
    return page(ctx, <Consent req={req} query={ctx.query.toString()} />);
  });

  app.post("/oauth/authorize", async (ctx) => {
    if (!ctx.state.viewer) return ctx.redirect("/sign-in");
    const form = await formBody(ctx.req);
    const query = new URLSearchParams(form.get("query") ?? "");
    let req: AuthRequest | Response;
    try {
      req = await check(query, true);
    } catch (error) {
      if (error instanceof OAuthError) return page(ctx, <AuthError message={error.message} />, 400);
      throw error;
    }
    if (req instanceof Response) return req;
    if (form.get("decision") !== "allow") {
      return redirectWith(req.redirectUri, { error: "access_denied", state: req.state, iss: origin });
    }
    const code = await issueCode(core.db, core.now, {
      clientId: req.clientId, person: ctx.state.viewer as PersonId, redirectUri: req.redirectUri,
      codeChallenge: req.challenge, resource: req.resource, scope: req.scope,
    });
    return redirectWith(req.redirectUri, { code, state: req.state, iss: origin });
  });

  app.post("/oauth/token", async (ctx) => {
    const form = await formBody(ctx.req);
    const fail = (error: string, description: string, status = 400) =>
      noStoreJson(ctx, { error, error_description: description }, status);
    const clientId = form.get("client_id") ?? "";
    if (form.get("grant_type") === "authorization_code") {
      const code = await redeemCode(core.db, core.now, form.get("code") ?? "");
      if (!code || code.clientId !== clientId || code.redirectUri !== form.get("redirect_uri")) {
        return fail("invalid_grant", "The code is wrong, used or expired.");
      }
      if (!(await pkceMatches(form.get("code_verifier") ?? "", code.codeChallenge))) {
        return fail("invalid_grant", "The code verifier doesn't match.");
      }
      const asked = form.get("resource");
      if (asked !== null && !sameResource(asked, code.resource, origin)) return fail("invalid_target", "Unknown resource.");
      const grant = createGrant(core.db, core.now, code);
      return noStoreJson(ctx, tokenJson(await issueTokens(core.db, core.now, grant, code.scope)));
    }
    if (form.get("grant_type") === "refresh_token") {
      const pair = await rotate(core.db, core.now, form.get("refresh_token") ?? "", clientId);
      if (!pair) return fail("invalid_grant", "The refresh token is wrong, used or expired. Connect again.");
      return noStoreJson(ctx, tokenJson(pair));
    }
    return fail("unsupported_grant_type", "Use authorization_code or refresh_token.");
  });

  app.post("/oauth/register", async (ctx) => {
    let body: unknown;
    try {
      body = await ctx.req.json();
    } catch {
      body = null;
    }
    // Anyone may register, and each one is a written row: a site-wide hourly
    // cap, counted from the table so it holds across restarts. No await from
    // here to the insert, so concurrent requests can't all pass the count.
    if (registeredSince(core.db, core.now() - 60 * 60_000) >= REGISTRATIONS_PER_HOUR) {
      ctx.header("Retry-After", "3600");
      return ctx.json({ error: "temporarily_unavailable", error_description: "Too many new apps. Try later." }, {
        status: 429,
      });
    }
    try {
      if (!body || typeof body !== "object") {
        throw new OAuthError("invalid_client_metadata", "Send JSON client metadata.");
      }
      const client = register(core.db, core.now, body);
      return noStoreJson(ctx, {
        client_id: client.clientId, client_name: client.name, redirect_uris: client.redirectUris,
        token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"], client_id_issued_at: Math.floor(core.now() / 1000),
      }, 201);
    } catch (error) {
      const e = error instanceof OAuthError ? error : new OAuthError("invalid_client_metadata", "Send JSON client metadata.");
      return ctx.json({ error: e.error, error_description: e.message }, { status: 400 });
    }
  });

  app.post("/oauth/revoke", async (ctx) => {
    const form = await formBody(ctx.req);
    await revokeToken(core.db, core.now, form.get("token") ?? "");
    return ctx.text("");
  });
}

/** Accepts the canonical /mcp URI, and the bare origin some clients send. */
function sameResource(asked: string, resource: string, origin: string): boolean {
  const a = asked.replace(/\/+$/, "");
  return a === resource || a === origin;
}

function tokenJson(p: { accessToken: string; refreshToken: string; expiresIn: number; scope: string }) {
  return {
    access_token: p.accessToken, token_type: "Bearer", expires_in: p.expiresIn,
    refresh_token: p.refreshToken, scope: p.scope,
  };
}

/** JSON that must not be cached (tokens, client ids). */
function noStoreJson(ctx: AppContext, body: unknown, status = 200): Response {
  ctx.header("Cache-Control", "no-store");
  return ctx.json(body, { status });
}

function redirectWith(uri: string, params: Record<string, string | null>): Response {
  const url = new URL(uri);
  for (const [k, v] of Object.entries(params)) if (v !== null) url.searchParams.set(k, v);
  return new Response(null, { status: 302, headers: { Location: url.toString() } });
}

function Consent({ req, query }: { req: AuthRequest; query: string }) {
  const host = new URL(req.redirectUri).host;
  const canWrite = req.scope.includes("thoughts.write");
  return (
    <Page title="Connect an app" signedIn>
      <h1>Let {req.clientName} use your Caeli?</h1>
      <p>It will send you back to <strong>{host}</strong>.</p>
      {req.localOnly
        ? <p className="notice">This app runs on your own computer. Only allow it if you started it.</p>
        : null}
      <ul>
        <li>Read the thoughts you can read, and your contacts' names</li>
        {canWrite ? <li>Save, reply, edit and delete thoughts as you, after showing you who'll read them</li> : null}
      </ul>
      <p className="dusk">You can disconnect it any time on the Connect page.</p>
      <form method="post" action="/oauth/authorize" className="actions">
        <input type="hidden" name="query" value={query} />
        <button className="primary" type="submit" name="decision" value="allow">Allow</button>
        <button type="submit" name="decision" value="deny">Don't allow</button>
      </form>
    </Page>
  );
}

function AuthError({ message }: { message: string }) {
  return (
    <Page title="Can't connect" signedIn={false}>
      <h1>This app can't connect</h1>
      <p>{message}</p>
    </Page>
  );
}

// Builds the app: middleware in order, then each area's routes.
// Persei's modules one by one: its barrel also pulls in file-system helpers
// that only work on Andromeda.
import { SqliteRateLimitStore, SqliteSessionStore } from "persei/adapters/sqlite.ts";
import { App } from "persei/app.ts";
import type { Context } from "persei/context.ts";
import { logger } from "persei/middleware.ts";
import { rateLimit } from "persei/rate-limit.ts";
import { bodyLimit, csrf } from "persei/security.ts";
import { session } from "persei/session.ts";
import type { PersonId } from "../core/types.ts";
import { mountAuth } from "../web/auth.tsx";
import { mountMcp } from "../mcp/route.ts";
import { mountOAuth } from "../oauth/routes.tsx";
import { mountConnect } from "../web/connect.tsx";
import { mountDeleteAccount } from "../web/delete-account.tsx";
import { mountDocs } from "../web/docs.tsx";
import { mountLegal } from "../web/legal.tsx";
import { mountLive } from "../web/live-route.ts";
import { mountPeople } from "../web/people.tsx";
import { mountThoughts } from "../web/thoughts.tsx";
import { mountThread } from "../web/thread.tsx";
import { mountWrite } from "../web/write.tsx";
import type { AppState, Deps } from "./deps.ts";

/** Routes that machines call with tokens, not browsers with cookies: no CSRF check. */
export const MACHINE_PATHS = ["/mcp", "/oauth/token", "/oauth/register", "/oauth/revoke", "/.well-known/"];

export type AppContext = Context<AppState>;
export type Mount = (app: App<AppState>, deps: Deps) => void;

export function buildApp(deps: Deps, mounts: Mount[] = []): App<AppState> {
  const { config, core } = deps;
  const app = new App<AppState>();
  const isMachine = (path: string) => MACHINE_PATHS.some((p) => path === p || path.startsWith(p));
  const checkOrigin = csrf<AppState>({ allowedOrigins: [config.origin] });

  if (!deps.quiet) app.use(logger());
  app.use(bodyLimit(256 * 1024));
  app.use((ctx, next) => (isMachine(ctx.path) ? next() : checkOrigin(ctx, next)));
  app.use(rateLimit<AppState>({
    store: new SqliteRateLimitStore(core.db),
    key: clientKey,
    rules: [
      { name: "sign-in", limit: 30, windowMs: 15 * 60_000, match: (c) => c.path.startsWith("/auth/") || c.path.startsWith("/sign-in") },
      { name: "token", limit: 60, windowMs: 60_000, match: (c) => c.path.startsWith("/oauth/") },
      { name: "mcp", limit: 300, windowMs: 60_000, match: (c) => c.path === "/mcp" },
      { name: "write", limit: 120, windowMs: 60_000, match: (c) => c.method !== "GET" && c.method !== "HEAD" },
      { name: "read", limit: 600, windowMs: 60_000, match: (c) => !c.path.startsWith("/assets/") },
    ],
  }));
  app.use(session<AppState>({
    secret: config.sessionSecret,
    store: new SqliteSessionStore(core.db),
    maxAgeSeconds: 30 * 24 * 60 * 60,
    cookie: { secure: config.production, httpOnly: true, sameSite: "Lax", path: "/" },
  }));
  app.use((ctx, next) => {
    ctx.state.viewer = currentViewer(deps, ctx.state.session.get("personId"));
    return next();
  });
  app.use((ctx, next) => {
    if (!isMachine(ctx.path)) return next();
    // Token routes use no cookies, so any origin may call them (browser-based MCP clients).
    ctx.header("Access-Control-Allow-Origin", "*");
    ctx.header("Access-Control-Allow-Headers", "Authorization, Content-Type, MCP-Protocol-Version, Mcp-Session-Id");
    ctx.header("Access-Control-Expose-Headers", "WWW-Authenticate");
    ctx.header("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    return ctx.method === "OPTIONS" ? ctx.noContent() : next();
  });
  app.use((ctx, next) => {
    ctx.header("X-Content-Type-Options", "nosniff");
    ctx.header("Referrer-Policy", "same-origin");
    if (!isMachine(ctx.path)) {
      ctx.header("X-Frame-Options", "DENY");
      // No form-action: Chrome applies it to the consent page's redirect back to the assistant.
      ctx.header("Content-Security-Policy", "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
    }
    if (config.production) ctx.header("Strict-Transport-Security", "max-age=31536000");
    return next();
  });
  app.get("/healthz", (ctx) => ctx.json({ ok: true }));

  mountAuth(app, deps);
  mountDeleteAccount(app, deps);
  mountPeople(app, deps);
  mountThoughts(app, deps);
  mountWrite(app, deps);
  mountThread(app, deps);
  mountLive(app, deps);
  mountOAuth(app, deps);
  mountMcp(app, deps);
  mountConnect(app, deps);
  mountLegal(app, deps);
  mountDocs(app, deps);
  for (const mount of mounts) mount(app, deps);
  return app;
}

/**
 * Who a request is from, for rate limits. Cloudflare sets CF-Connecting-IP on
 * every request and overwrites any value the client sent, so it can't be
 * spoofed. (Persei's default trusts Fly-Client-IP and X-Forwarded-For, which a
 * client can set freely when Fly isn't in front.) Without it (tests), one bucket.
 */
export function clientKey(ctx: AppContext): string {
  return ctx.req.headers.get("cf-connecting-ip")?.trim() || "local";
}

function currentViewer(deps: Deps, value: unknown): PersonId | null {
  if (typeof value !== "string") return null;
  const row = deps.core.db.prepare("SELECT id FROM people WHERE id = ? AND deleted_at IS NULL").get(value);
  return row ? (value as PersonId) : null;
}

// Builds the app: middleware in order, then each area's routes.
// Persei's modules one by one: its barrel also pulls in file-system helpers
// that only work on Andromeda.
import { App } from "persei/app.ts";
import type { Context } from "persei/context.ts";
import type { Middleware } from "persei/types.ts";
import { MemoryRateLimitStore, rateLimit } from "persei/rate-limit.ts";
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
import { SessionTable } from "./sessions.ts";

/** Routes that machines call with tokens, not browsers with cookies: no CSRF check. */
export const MACHINE_PATHS = ["/mcp", "/oauth/token", "/oauth/register", "/oauth/revoke", "/.well-known/"];

export type AppContext = Context<AppState>;
export type Mount = (app: App<AppState>, deps: Deps) => void;

export function buildApp(deps: Deps, mounts: Mount[] = []): App<AppState> {
  const { config, core } = deps;
  const app = new App<AppState>();
  const isMachine = (path: string) => MACHINE_PATHS.some((p) => path === p || path.startsWith(p));
  const checkOrigin = csrf<AppState>({ allowedOrigins: [config.origin] });

  if (!deps.quiet) app.use(requestLog());
  app.use(bodyLimit(256 * 1024));
  app.use((ctx, next) => (isMachine(ctx.path) ? next() : checkOrigin(ctx, next)));
  app.use(rateLimit<AppState>({
    // In memory, not SQLite: one Durable Object sees every request, so the
    // counts are exact without costing a written row per request. They start
    // over if the object is evicted, which takes a quiet spell.
    store: new MemoryRateLimitStore(),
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
    store: new SessionTable(core.db),
    maxAgeSeconds: 30 * 24 * 60 * 60,
    cookie: { secure: config.production, httpOnly: true, sameSite: "Lax", path: "/" },
  }));
  app.use((ctx, next) => {
    ctx.state.viewer = currentViewer(deps, ctx.state.session.get("personId"));
    return next();
  });
  // A budget for the whole site, on top of each client's: the requests anyone
  // can send that write rows (a registered client, a session holding sign-in
  // state). With many addresses, per-client limits alone could still spend the
  // free plan's 100,000 written rows a day. These cap it at about 26,000; past
  // them, new sign-ins wait, and everything else keeps working.
  app.use(rateLimit<AppState>({
    store: new MemoryRateLimitStore(),
    key: () => "site",
    rules: [
      { name: "site-register", limit: 100, windowMs: 60 * 60_000, match: (c) => c.path === "/oauth/register" },
      { name: "site-sign-in", limit: 300, windowMs: 60 * 60_000, match: (c) => !c.state.viewer && startsSignIn(c) },
    ],
  }));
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
 * An IPv6 client usually holds a whole /64, so that is one bucket too.
 */
export function clientKey(ctx: AppContext): string {
  const ip = ctx.req.headers.get("cf-connecting-ip")?.trim();
  if (!ip) return "local";
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) return mapped[1]!;
  return ip.includes(":") ? ipv6Prefix64(ip) : ip;
}

/** The first four groups of an IPv6 address, in full, e.g. "2001:db8:0:0". */
export function ipv6Prefix64(ip: string): string {
  const address = ip.toLowerCase().split("%")[0]!;
  const [head = "", tail] = address.split("::");
  const front = head ? head.split(":") : [];
  const back = tail === undefined ? [] : tail ? tail.split(":") : [];
  const zeros = tail === undefined ? [] : Array<string>(Math.max(0, 8 - front.length - back.length)).fill("0");
  const groups = [...front, ...zeros, ...back];
  return groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":");
}

/**
 * One log line per request: method, path, status, time. Invite links carry
 * their secret in the path, so it is cut out.
 */
function requestLog(): Middleware<AppState> {
  return async (ctx, next) => {
    const start = performance.now();
    await next();
    const ms = Math.round(performance.now() - start);
    const path = ctx.path.replace(/^\/invite\/[^/]+/, "/invite/…");
    console.log(`${ctx.method} ${path} -> ${ctx.response?.status ?? "-"} (${ms}ms)`);
  };
}

/** Requests that save a signed-out visitor's session: the start of a sign-in. */
function startsSignIn(ctx: AppContext): boolean {
  if (ctx.method !== "GET") return false;
  return ctx.path === "/auth/github" || ctx.path === "/oauth/authorize" || ctx.path.startsWith("/invite/");
}

function currentViewer(deps: Deps, value: unknown): PersonId | null {
  if (typeof value !== "string") return null;
  const row = deps.core.db.prepare("SELECT id FROM people WHERE id = ? AND deleted_at IS NULL").get(value);
  return row ? (value as PersonId) : null;
}

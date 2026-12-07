// The end-to-end stack on real ports: a fake GitHub, and Caeli built exactly
// as server.tsx builds it (same deps, app and background jobs), with its own
// SQLite file. Only GitHub's two hosts are pointed at the fake.
import { serve } from "andromeda:http";
import { buildApp } from "../../src/app/build.ts";
import { createDeps } from "../../src/app/create.ts";
import type { Deps } from "../../src/app/deps.ts";
import { startJobs } from "../../src/app/jobs.ts";
import { type Config, loadConfig } from "../../src/config.ts";

/** A GitHub account the fake knows. Its sign-in code and token are made from the login. */
export interface GithubAccount {
  id: number;
  login: string;
  name: string;
}

export interface Caeli {
  /** The URL this server listens on (may differ from config.origin after a restart). */
  base: string;
  deps: Deps;
  app: ReturnType<typeof buildApp>;
  stopJobs: () => void;
}

/** Short, so the journey waits for real holds without taking long. */
export const HOLD_MS = 1500;

export function startFakeGithub(port: number, accounts: GithubAccount[]): string {
  const byLogin = new Map(accounts.map((a) => [a.login, a]));
  serve(async (req: Request) => {
    const url = new URL(req.url);
    if (url.pathname === "/login/oauth/access_token" && req.method === "POST") {
      const { code = "" } = await req.json() as { code?: string };
      return Response.json(byLogin.has(code) ? { access_token: `gho_${code}` } : { error: "bad_verification_code" });
    }
    if (url.pathname === "/user") {
      const login = (req.headers.get("authorization") ?? "").replace(/^Bearer gho_/, "");
      const account = byLogin.get(login);
      return account ? Response.json(account) : new Response("Bad credentials", { status: 401 });
    }
    return new Response("Not Found", { status: 404 });
  }, { port, hostname: "127.0.0.1" });
  return `http://127.0.0.1:${port}`;
}

/** Sends Caeli's calls to github.com and api.github.com to the fake, over the network. */
function viaFake(github: string): typeof fetch {
  return ((input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.host === "github.com" || url.host === "api.github.com") {
      return fetch(`${github}${url.pathname}${url.search}`, init);
    }
    return fetch(input, init);
  }) as typeof fetch;
}

export function e2eConfig(port: number, dbPath: string): Config {
  const env: Record<string, string> = {
    PORT: String(port), PUBLIC_ORIGIN: `http://127.0.0.1:${port}`, DB_PATH: dbPath,
    SENDING_HOLD_MS: String(HOLD_MS), OWNER_GITHUB_LOGIN: "ana",
    GITHUB_CLIENT_ID: "e2e-client", GITHUB_CLIENT_SECRET: "e2e-secret",
  };
  return loadConfig((name) => env[name]);
}

/** Starts Caeli on `port` and waits until it answers over the network. */
export async function startCaeli(config: Config, port: number, github: string): Promise<Caeli> {
  const deps = createDeps(config, { fetcher: viaFake(github), quiet: true });
  const app = buildApp(deps);
  void app.listen({ port, hostname: "127.0.0.1" });
  const stopJobs = startJobs(deps);
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(`${base}/healthz`, { signal: AbortSignal.timeout(1000) })).ok) return { base, deps, app, stopJobs };
    } catch {
      // Not listening yet.
    }
    await sleep(100);
  }
  throw new Error(`Caeli didn't start on ${base}`);
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

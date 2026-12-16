// Drives the whole app in memory: a browser with a cookie jar, and a fake GitHub.
import { buildApp } from "../src/app/build.ts";
import { createDeps } from "../src/app/create.ts";
import type { Deps } from "../src/app/deps.ts";
import { loadConfig } from "../src/config.ts";
import { type Browser, browser } from "./browser.ts";
import { RecordingLive } from "./live.ts";
import { memoryDb } from "./sqlite.ts";

export { type Browser, browser, ORIGIN } from "./browser.ts";

export interface GithubUser {
  id: number;
  login: string;
  name: string | null;
}

export interface TestServer {
  deps: Deps;
  /** Who the fake GitHub says is signing in next. */
  github: { next: GithubUser };
  /** Other URLs the server may fetch (client metadata documents), by URL. */
  web: Map<string, unknown>;
  browser(): TestBrowser;
  tick(ms: number): void;
}

export function server(): TestServer {
  let time = 1_800_000_000_000;
  const github = { next: { id: 1, login: "owner", name: "Owner" } as GithubUser };
  const web = new Map<string, unknown>();
  const fakeGithub = (async (input: string | URL | Request) => {
    const url = String(input);
    if (web.has(url)) return Response.json(web.get(url));
    if (url.endsWith("/access_token")) return Response.json({ access_token: "fake" });
    return Response.json(github.next);
  }) as typeof fetch;
  const config = loadConfig((name) => ({ OWNER_GITHUB_LOGIN: "owner" } as Record<string, string>)[name]);
  const deps = createDeps(config, memoryDb(), new RecordingLive(), { fetcher: fakeGithub, quiet: true });
  deps.core.now = () => time;
  const app = buildApp(deps);
  const self: TestServer = {
    deps,
    github,
    web,
    browser: () => withSignIn(browser((req) => app.fetch(req))),
    tick: (ms) => {
      time += ms;
    },
  };
  return self;
}

/** A browser on the in-memory server that can sign in through its fake GitHub. */
export interface TestBrowser extends Browser {
  signIn(server: TestServer, user: GithubUser): Promise<Response>;
}

function withSignIn(b: Browser): TestBrowser {
  return {
    ...b,
    async signIn(srv, user) {
      srv.github.next = user;
      const start = await b.get("/auth/github");
      const state = new URL(start.headers.get("location") ?? "").searchParams.get("state") ?? "";
      return b.get(`/auth/github/callback?code=c&state=${state}`);
    },
  };
}

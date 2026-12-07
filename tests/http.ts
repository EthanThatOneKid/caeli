// Drives the whole app in memory: a browser with a cookie jar, and a fake GitHub.
import { buildApp } from "../src/app/build.ts";
import { createDeps } from "../src/app/create.ts";
import type { Deps } from "../src/app/deps.ts";
import { loadConfig } from "../src/config.ts";

export const ORIGIN = "http://localhost:8080";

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
  browser(): Browser;
  tick(ms: number): void;
}

export interface Browser {
  get(path: string): Promise<Response>;
  /** Any request, with extra headers. */
  send(path: string, init?: RequestInit): Promise<Response>;
  /** `origin` defaults to Caeli's own; pass another to act as a different site. */
  post(path: string, form?: Record<string, string>, origin?: string): Promise<Response>;
  /** Signs in through the GitHub flow as `user`. */
  signIn(server: TestServer, user: GithubUser): Promise<Response>;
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
  const deps = createDeps({ ...config, dbPath: ":memory:" }, { fetcher: fakeGithub, quiet: true });
  deps.core.now = () => time;
  const app = buildApp(deps);
  const self: TestServer = {
    deps,
    github,
    web,
    browser: () => browser((req) => app.fetch(req)),
    tick: (ms) => {
      time += ms;
    },
  };
  return self;
}

function browser(fetchApp: (req: Request) => Promise<Response>): Browser {
  const jar = new Map<string, string>();
  async function send(path: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    if (jar.size) headers.set("cookie", [...jar].map(([k, v]) => `${k}=${v}`).join("; "));
    const req = new Request(new URL(path, ORIGIN), { method: init.method, body: init.body });
    // Andromeda's Request ignores init.headers, so set them on the instance.
    Object.defineProperty(req, "headers", { value: headers });
    const res = await fetchApp(req);
    // Andromeda's getSetCookie() comes back empty; one cookie per response is all Caeli sets.
    const setCookie = res.headers.getSetCookie?.().length ? res.headers.getSetCookie() : [res.headers.get("set-cookie") ?? ""];
    for (const line of setCookie.filter(Boolean)) {
      const [pair = ""] = line.split(";");
      const eq = pair.indexOf("=");
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      if (/max-age=0|expires=thu, 01 jan 1970/i.test(line) || value === "") jar.delete(name);
      else jar.set(name, value);
    }
    return res;
  }
  const b: Browser = {
    get: (path) => send(path),
    send,
    post: (path, form = {}, origin = ORIGIN) =>
      send(path, { method: "POST", body: new URLSearchParams(form), headers: { origin } }),
    async signIn(srv, user) {
      srv.github.next = user;
      const start = await send("/auth/github");
      const state = new URL(start.headers.get("location") ?? "").searchParams.get("state") ?? "";
      return send(`/auth/github/callback?code=c&state=${state}`);
    },
  };
  return b;
}

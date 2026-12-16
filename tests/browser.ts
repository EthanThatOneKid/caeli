// A browser with a cookie jar that talks to any fetch handler: the app in
// memory (tests/http.ts) or the Worker (tests/worker). Nothing Node-only here.

/** Caeli's origin in development and tests (wrangler dev's port). */
export const ORIGIN = "http://localhost:8787";

export interface Browser {
  get(path: string): Promise<Response>;
  /** Any request, with extra headers. */
  send(path: string, init?: RequestInit): Promise<Response>;
  /** `origin` defaults to Caeli's own; pass another to act as a different site. */
  post(path: string, form?: Record<string, string>, origin?: string): Promise<Response>;
  /** The Cookie header this browser would send, for a WebSocket it opens itself. */
  cookie(): string;
}

/** A browser with its own cookie jar, talking to `fetchApp` as if from `origin`. */
export function browser(fetchApp: (req: Request) => Promise<Response>, origin = ORIGIN): Browser {
  const jar = new Map<string, string>();
  const cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
  async function send(path: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    if (jar.size) headers.set("cookie", cookie());
    // Like a browser handing redirects back to the page: never followed here.
    const url = new URL(path, origin);
    const req = new Request(url, { method: init.method, body: init.body, headers, redirect: "manual" });
    const res = await fetchApp(req);
    for (const line of res.headers.getSetCookie()) {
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
    cookie,
    post: (path, form = {}, from = origin) =>
      send(path, { method: "POST", body: new URLSearchParams(form), headers: { origin: from } }),
  };
  return b;
}

// A fake GitHub for the workers and end-to-end tests. Miniflare sends the
// Worker's outbound requests here (outboundService), so Caeli's real sign-in
// code talks to it as it would to github.com and api.github.com. A sign-in
// code is the account's login; the token it trades for is made from that.
import { Response, type Request } from "miniflare";

export interface GithubAccount {
  id: number;
  login: string;
  name: string;
}

export const ACCOUNTS: GithubAccount[] = [
  { id: 101, login: "ana", name: "Ana Example" },
  { id: 102, login: "ben", name: "Ben Example" },
  { id: 103, login: "cal", name: "Cal Example" },
];

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

export function fakeGithub(accounts: GithubAccount[] = ACCOUNTS): (request: Request) => Promise<Response> {
  const byLogin = new Map(accounts.map((a) => [a.login, a]));
  return async (request) => {
    const url = new URL(request.url);
    if (url.host === "github.com" && url.pathname === "/login/oauth/access_token" && request.method === "POST") {
      const { code = "" } = await request.json() as { code?: string };
      return json(byLogin.has(code) ? { access_token: `gho_${code}` } : { error: "bad_verification_code" });
    }
    if (url.host === "api.github.com" && url.pathname === "/user") {
      if (!request.headers.get("user-agent")) return new Response("User-Agent required", { status: 403 });
      const login = (request.headers.get("authorization") ?? "").replace(/^Bearer gho_/, "");
      const account = byLogin.get(login);
      return account ? json(account) : json({ message: "Bad credentials" }, 401);
    }
    // An assistant's client metadata document (OAuth Client ID Metadata).
    if (url.href === "https://client.example/meta.json") {
      return json({ client_id: url.href, client_name: "Example", redirect_uris: ["https://client.example/cb"] });
    }
    if (url.href === "https://client.example/moved.json") {
      return new Response(null, { status: 302, headers: { location: "https://client.example/meta.json" } });
    }
    return new Response(`The test network has no ${url.host}`, { status: 502 });
  };
}

// GitHub sign-in (OAuth web flow). Caeli only reads who you are; it never
// keeps the GitHub token.
import type { GithubProfile } from "../core/accounts.ts";

export interface GithubApp {
  clientId: string;
  clientSecret: string;
  /** e.g. https://caeli.etok.me/auth/github/callback */
  redirectUri: string;
}

/** A slow GitHub must not hold a request open, so every call is bounded. */
const TIMEOUT_MS = 10_000;

export function authorizeUrl(app: GithubApp, state: string): string {
  const url = new URL("https://github.com/login/oauth/authorize");
  url.searchParams.set("client_id", app.clientId);
  url.searchParams.set("redirect_uri", app.redirectUri);
  url.searchParams.set("state", state);
  // No scopes: the public profile is all Caeli needs.
  url.searchParams.set("allow_signup", "true");
  return url.toString();
}

/** Trades the callback's code for the person's public GitHub profile. */
export async function profileFromCode(app: GithubApp, code: string, fetcher: typeof fetch = fetch): Promise<GithubProfile> {
  const tokenRes = await fetcher("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { "Accept": "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({
      client_id: app.clientId,
      client_secret: app.clientSecret,
      code,
      redirect_uri: app.redirectUri,
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const token = await tokenRes.json() as { access_token?: string; error?: string };
  if (!token.access_token) throw new Error(`GitHub sign-in failed: ${token.error ?? tokenRes.status}`);
  const userRes = await fetcher("https://api.github.com/user", {
    headers: {
      "Accept": "application/vnd.github+json",
      "Authorization": `Bearer ${token.access_token}`,
      "User-Agent": "caeli",
    },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!userRes.ok) throw new Error(`GitHub profile request failed: ${userRes.status}`);
  const user = await userRes.json() as { id: number; login: string; name: string | null };
  return { id: String(user.id), login: user.login, name: user.name };
}

// What a sign-in in progress has to remember: GitHub's state value, an invite
// being accepted, an assistant's authorization request to return to. It lives
// in a short-lived signed cookie, not a session row, so a signed-out visitor
// writes nothing to the database. On the free plan written rows are a daily
// quota, and anyone can start a sign-in.
import { signValue, unsignValue } from "persei/cookies.ts";
import type { AppContext } from "../app/build.ts";

export interface PendingSignIn {
  /** The state value sent to GitHub, checked on the way back. */
  state?: string;
  /** The raw invite token, until the sign-in that accepts it. */
  invite?: string;
  /** An /oauth/authorize URL to go back to once signed in. */
  returnTo?: string;
}

const COOKIE = "caeli_sign_in";
const MAX_AGE_SECONDS = 30 * 60;
/** Browsers drop cookies over about 4 KB; a longer return URL just isn't kept. */
const MAX_RETURN_TO = 2000;

export async function readPending(ctx: AppContext, secret: string): Promise<PendingSignIn> {
  const raw = ctx.cookies.get(COOKIE);
  if (!raw) return {};
  const value = await unsignValue(raw, secret);
  if (!value) return {};
  try {
    const parsed = JSON.parse(fromBase64Url(value)) as PendingSignIn & { exp?: number };
    if (typeof parsed.exp !== "number" || parsed.exp <= Date.now()) return {};
    const out: PendingSignIn = {};
    if (typeof parsed.state === "string") out.state = parsed.state;
    if (typeof parsed.invite === "string") out.invite = parsed.invite;
    if (typeof parsed.returnTo === "string") out.returnTo = parsed.returnTo;
    return out;
  } catch {
    return {};
  }
}

/** Merges `changes` into the pending sign-in and sets the cookie again. */
export async function updatePending(
  ctx: AppContext,
  secret: string,
  secure: boolean,
  changes: PendingSignIn,
): Promise<void> {
  const next = { ...(await readPending(ctx, secret)), ...changes };
  if (next.returnTo && next.returnTo.length > MAX_RETURN_TO) delete next.returnTo;
  const value = toBase64Url(JSON.stringify({ ...next, exp: Date.now() + MAX_AGE_SECONDS * 1000 }));
  ctx.cookies.set(COOKIE, await signValue(value, secret), {
    httpOnly: true, secure, sameSite: "Lax", path: "/", maxAge: MAX_AGE_SECONDS,
  });
}

export function clearPending(ctx: AppContext, secure: boolean): void {
  if (ctx.cookies.has(COOKIE)) ctx.cookies.delete(COOKIE, { httpOnly: true, secure, sameSite: "Lax", path: "/" });
}

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): string {
  const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
}

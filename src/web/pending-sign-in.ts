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

/** __Host- in production, so a sibling subdomain can't plant one; see cookieName below. */
const cookieName = (secure: boolean) => (secure ? "__Host-caeli_sign_in" : "caeli_sign_in");
/** Signed values carry their purpose, so no other signed cookie passes for this one. */
const PURPOSE = "pending-sign-in:";
const MAX_AGE_SECONDS = 30 * 60;
/** Browsers drop cookies over about 4 KB; a longer return URL just isn't kept. */
const MAX_RETURN_TO = 2000;

export async function readPending(ctx: AppContext, secret: string, secure: boolean): Promise<PendingSignIn> {
  const raw = ctx.cookies.get(cookieName(secure));
  if (!raw) return {};
  const value = await unsignValue(raw, secret);
  if (!value?.startsWith(PURPOSE)) return {};
  try {
    const parsed = JSON.parse(fromBase64Url(value.slice(PURPOSE.length))) as PendingSignIn & { exp?: number };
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
  const next = { ...(await readPending(ctx, secret, secure)), ...changes };
  if (next.returnTo && next.returnTo.length > MAX_RETURN_TO) delete next.returnTo;
  const value = toBase64Url(JSON.stringify({ ...next, exp: Date.now() + MAX_AGE_SECONDS * 1000 }));
  ctx.cookies.set(cookieName(secure), await signValue(PURPOSE + value, secret), {
    httpOnly: true, secure, sameSite: "Lax", path: "/", maxAge: MAX_AGE_SECONDS,
  });
}

export function clearPending(ctx: AppContext, secure: boolean): void {
  const name = cookieName(secure);
  if (ctx.cookies.has(name)) ctx.cookies.delete(name, { httpOnly: true, secure, sameSite: "Lax", path: "/" });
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

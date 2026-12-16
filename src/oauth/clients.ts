// Who's asking: registered clients, and clients whose id is the URL of their
// metadata document (fetched with guards against reaching private hosts).
import type { Db } from "../db/open.ts";
import { newId } from "../core/ids.ts";
import type { Clock } from "../core/types.ts";
import { type Client, getClient, putClient } from "./store.ts";

const CACHE_MS = 24 * 60 * 60_000;
const MAX_BYTES = 16 * 1024;
const TIMEOUT_MS = 5_000;

export class OAuthError extends Error {
  readonly error: string;
  constructor(error: string, description: string) {
    super(description);
    this.error = error;
  }
}

/**
 * Finds the client, fetching its metadata document when its id is an HTTPS
 * URL. With `remember` false (a signed-out request) the document is used
 * but not stored.
 */
export async function resolveClient(
  db: Db,
  now: Clock,
  clientId: string,
  fetcher: typeof fetch,
  remember = true,
): Promise<Client> {
  const known = getClient(db, clientId);
  if (known && (known.kind === "registered" || now() - known.refreshedAt < CACHE_MS)) return known;
  if (!isMetadataUrl(clientId)) throw new OAuthError("invalid_client", "Unknown client.");
  const doc = await fetchMetadata(clientId, fetcher);
  const client = { clientId, kind: "metadata" as const, name: doc.name, redirectUris: doc.redirectUris };
  if (!remember) return { ...client, refreshedAt: now() };
  putClient(db, now, client);
  return getClient(db, clientId) as Client;
}

function isMetadataUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.pathname !== "/" && !url.hash && publicHost(url.hostname);
  } catch {
    return false;
  }
}

/**
 * Refuses hosts that name this machine or a private network. Workers can't
 * reach private networks anyway, and fetch can't resolve DNS first, so this
 * is a second line; HTTPS, the size cap and the timeout limit the rest.
 */
export function publicHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal")) return false;
  if (/^[\d.]+$/.test(h)) {
    const [a = 0, b = 0] = h.split(".").map(Number);
    return !(a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224);
  }
  if (h.includes(":")) return false; // IPv6 literals: refuse rather than classify.
  return h.includes(".");
}

interface Metadata {
  name: string;
  redirectUris: string[];
}

async function fetchMetadata(clientId: string, fetcher: typeof fetch): Promise<Metadata> {
  let res: Response;
  try {
    res = await fetcher(clientId, {
      headers: { Accept: "application/json" },
      // Never follow a redirect: it could point anywhere. Workers has no
      // redirect: "error", so a 3xx comes back and fails the res.ok check.
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new OAuthError("invalid_client", "Couldn't fetch the client's metadata document.");
  }
  if (!res.ok) {
    await res.body?.cancel(); // An unread body holds the connection open.
    throw new OAuthError("invalid_client", "The client's metadata document didn't load.");
  }
  const text = await res.text();
  if (text.length > MAX_BYTES) throw new OAuthError("invalid_client", "The client's metadata document is too big.");
  let doc: { client_id?: unknown; client_name?: unknown; redirect_uris?: unknown };
  try {
    doc = JSON.parse(text);
  } catch {
    throw new OAuthError("invalid_client", "The client's metadata document isn't JSON.");
  }
  if (doc.client_id !== clientId) throw new OAuthError("invalid_client", "The metadata document names a different client.");
  return { name: clientName(doc.client_name, clientId), redirectUris: redirectUris(doc.redirect_uris) };
}

export interface Registration {
  client_name?: unknown;
  redirect_uris?: unknown;
}

/** Dynamic Client Registration (RFC 7591): deprecated in MCP, kept for clients that still use it. */
export function register(db: Db, now: Clock, body: Registration): Client {
  const clientId = `caeli-${newId()}`;
  const uris = redirectUris(body.redirect_uris);
  putClient(db, now, { clientId, kind: "registered", name: clientName(body.client_name, "An app"), redirectUris: uris });
  return getClient(db, clientId) as Client;
}

/**
 * Site-wide, since anyone can register: 2,400 a day. Each insert, and the
 * prune that later deletes it, writes the row and two indexes, so about
 * 15,000 written rows a day at most.
 */
export const REGISTRATIONS_PER_HOUR = 100;

/** How many clients registered after `since`. Reads only those rows (index oauth_clients_registered). */
export function registeredSince(db: Db, since: number): number {
  const row = db.prepare("SELECT COUNT(*) AS n FROM oauth_clients WHERE kind = 'registered' AND created_at > ?")
    .get(since) as { n: number };
  return row.n;
}

/** A client no one connected with is dropped after a day, so registering can't fill storage. */
export const UNUSED_CLIENT_MS = 24 * 60 * 60_000;
let pruneAfter = 0;

/** Drops clients unused for a day (no grant, no code) and codes a day past expiry. At most hourly. */
export function pruneUnused(db: Db, now: Clock, force = false): number {
  if (!force && now() < pruneAfter) return 0;
  pruneAfter = now() + 60 * 60_000;
  const cutoff = now() - UNUSED_CLIENT_MS;
  db.prepare("DELETE FROM oauth_codes WHERE expires_at < ?").run(cutoff);
  return db.prepare(`DELETE FROM oauth_clients WHERE refreshed_at < ? AND created_at < ?
    AND NOT EXISTS (SELECT 1 FROM oauth_grants g WHERE g.client_id = oauth_clients.client_id)
    AND NOT EXISTS (SELECT 1 FROM oauth_codes c WHERE c.client_id = oauth_clients.client_id)`)
    .run(cutoff, cutoff).changes;
}

function clientName(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, 80) : fallback;
}

function redirectUris(value: unknown): string[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 10) {
    throw new OAuthError("invalid_redirect_uri", "Give one to ten redirect URIs.");
  }
  return value.map((v) => {
    if (typeof v !== "string") throw new OAuthError("invalid_redirect_uri", "Redirect URIs must be strings.");
    let url: URL;
    try {
      url = new URL(v);
    } catch {
      throw new OAuthError("invalid_redirect_uri", "A redirect URI isn't a URL.");
    }
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]";
    if (url.hash || (url.protocol !== "https:" && !(url.protocol === "http:" && local))) {
      throw new OAuthError("invalid_redirect_uri", "Redirect URIs must be HTTPS, or http on localhost.");
    }
    return v;
  });
}

/**
 * redirectAllowed says whether a client registered this redirect URI. On an
 * http loopback address the port may differ (RFC 8252, section 7.3): apps on
 * the person's machine, like Claude Code, pick a free port at each sign-in.
 */
export function redirectAllowed(client: Client, uri: string): boolean {
  if (client.redirectUris.includes(uri)) return true;
  const asked = withoutPort(uri);
  return asked !== null && client.redirectUris.some((r) => withoutPort(r) === asked);
}

/** An http loopback URI with its port taken out, or null for any other URI. */
function withoutPort(uri: string): string | null {
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return null;
  }
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]";
  if (url.protocol !== "http:" || !local || url.username || url.password || url.hash) return null;
  return `http://${url.hostname}${url.pathname}${url.search}`;
}

/** True when every redirect URI stays on the person's own machine. */
export function onlyLocal(client: Client): boolean {
  return client.redirectUris.every((u) => /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(u));
}

/** PKCE S256: base64url(sha256(verifier)) must equal the challenge. */
export async function pkceMatches(verifier: string, challenge: string): Promise<boolean> {
  if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) return false;
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  let binary = "";
  for (const byte of digest) binary += String.fromCharCode(byte);
  const encoded = btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return encoded === challenge;
}

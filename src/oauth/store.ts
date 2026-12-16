// OAuth state: clients, codes, grants and tokens. Secrets are stored hashed.
import type { Db } from "../db/open.ts";
import { transaction } from "../db/open.ts";
import { hashToken, newId, newToken } from "../core/ids.ts";
import type { Clock, PersonId } from "../core/types.ts";

export const SCOPES = ["thoughts.read", "thoughts.write"] as const;
export const ACCESS_TTL_MS = 60 * 60_000;
export const REFRESH_TTL_MS = 60 * 24 * 60 * 60_000;
const CODE_TTL_MS = 5 * 60_000;

export interface Client {
  clientId: string;
  kind: "registered" | "metadata";
  name: string;
  redirectUris: string[];
  refreshedAt: number;
}

export function getClient(db: Db, clientId: string): Client | null {
  const row = db.prepare("SELECT * FROM oauth_clients WHERE client_id = ?").get(clientId) as
    | { client_id: string; kind: Client["kind"]; name: string; redirect_uris: string; refreshed_at: number }
    | undefined;
  if (!row) return null;
  return {
    clientId: row.client_id, kind: row.kind, name: row.name,
    redirectUris: JSON.parse(row.redirect_uris) as string[], refreshedAt: row.refreshed_at,
  };
}

export function putClient(db: Db, now: Clock, c: Omit<Client, "refreshedAt">): void {
  db.prepare(`INSERT INTO oauth_clients (client_id, kind, name, redirect_uris, created_at, refreshed_at)
    VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (client_id) DO UPDATE SET name = excluded.name,
    redirect_uris = excluded.redirect_uris, refreshed_at = excluded.refreshed_at`)
    .run(c.clientId, c.kind, c.name, JSON.stringify(c.redirectUris), now(), now());
}

export interface CodeRequest {
  clientId: string;
  person: PersonId;
  redirectUri: string;
  codeChallenge: string;
  resource: string;
  scope: string;
}

export async function issueCode(db: Db, now: Clock, r: CodeRequest): Promise<string> {
  const code = newToken();
  db.prepare(`INSERT INTO oauth_codes (code_hash, client_id, person_id, redirect_uri, code_challenge,
    resource, scope, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(await hashToken(code), r.clientId, r.person, r.redirectUri, r.codeChallenge, r.resource, r.scope,
      now() + CODE_TTL_MS);
  return code;
}

/** Uses a code once. Returns its request, or null if unknown, used or expired. */
export async function redeemCode(db: Db, now: Clock, code: string): Promise<CodeRequest | null> {
  const hash = await hashToken(code);
  return transaction(db, () => {
    const row = db.prepare("SELECT * FROM oauth_codes WHERE code_hash = ?").get(hash) as
      | { client_id: string; person_id: PersonId; redirect_uri: string; code_challenge: string;
          resource: string; scope: string; expires_at: number; used_at: number | null }
      | undefined;
    if (!row || row.used_at !== null || row.expires_at <= now()) return null;
    db.prepare("UPDATE oauth_codes SET used_at = ? WHERE code_hash = ?").run(now(), hash);
    return {
      clientId: row.client_id, person: row.person_id, redirectUri: row.redirect_uri,
      codeChallenge: row.code_challenge, resource: row.resource, scope: row.scope,
    };
  });
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  scope: string;
}

export function createGrant(db: Db, now: Clock, r: CodeRequest): string {
  const id = newId();
  db.prepare(`INSERT INTO oauth_grants (id, client_id, person_id, resource, scope, created_at)
    VALUES (?, ?, ?, ?, ?, ?)`).run(id, r.clientId, r.person, r.resource, r.scope, now());
  return id;
}

export async function issueTokens(db: Db, now: Clock, grantId: string, scope: string): Promise<TokenPair> {
  const accessToken = newToken();
  const refreshToken = newToken();
  const insert = db.prepare(`INSERT INTO oauth_tokens (token_hash, kind, grant_id, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?)`);
  insert.run(await hashToken(accessToken), "access", grantId, now() + ACCESS_TTL_MS, now());
  insert.run(await hashToken(refreshToken), "refresh", grantId, now() + REFRESH_TTL_MS, now());
  return { accessToken, refreshToken, expiresIn: ACCESS_TTL_MS / 1000, scope };
}

export interface GrantView {
  id: string;
  clientId: string;
  person: PersonId;
  resource: string;
  scope: string;
}

/** The live grant behind a token of `kind`, or null. */
export async function grantFor(db: Db, now: Clock, token: string, kind: "access" | "refresh"): Promise<GrantView | null> {
  const row = db.prepare(`SELECT g.id, g.client_id, g.person_id, g.resource, g.scope FROM oauth_tokens t
    JOIN oauth_grants g ON g.id = t.grant_id JOIN people p ON p.id = g.person_id
    WHERE t.token_hash = ? AND t.kind = ? AND t.expires_at > ? AND t.revoked_at IS NULL
    AND t.used_at IS NULL AND g.revoked_at IS NULL AND p.deleted_at IS NULL`)
    .get(await hashToken(token), kind, now()) as
    | { id: string; client_id: string; person_id: PersonId; resource: string; scope: string }
    | undefined;
  if (!row) return null;
  // At most once a minute, so a busy assistant doesn't spend a written row on every call.
  if (kind === "access") {
    db.prepare(`UPDATE oauth_grants SET last_used_at = ? WHERE id = ?
      AND (last_used_at IS NULL OR last_used_at <= ?)`).run(now(), row.id, now() - 60_000);
  }
  return { id: row.id, clientId: row.client_id, person: row.person_id, resource: row.resource, scope: row.scope };
}

/**
 * Trades a refresh token for a new pair. A refresh token works once; using
 * one again means it leaked, so the whole grant is revoked.
 */
export async function rotate(db: Db, now: Clock, refreshToken: string, clientId: string): Promise<TokenPair | null> {
  const hash = await hashToken(refreshToken);
  const row = db.prepare(`SELECT t.grant_id, t.used_at, g.client_id, g.scope FROM oauth_tokens t
    JOIN oauth_grants g ON g.id = t.grant_id WHERE t.token_hash = ? AND t.kind = 'refresh'`).get(hash) as
    { grant_id: string; used_at: number | null; client_id: string; scope: string } | undefined;
  if (!row || row.client_id !== clientId) return null;
  if (row.used_at !== null) {
    revokeGrant(db, now, row.grant_id);
    return null;
  }
  const grant = await grantFor(db, now, refreshToken, "refresh");
  if (!grant) return null;
  db.prepare("UPDATE oauth_tokens SET used_at = ? WHERE token_hash = ?").run(now(), hash);
  return issueTokens(db, now, grant.id, grant.scope);
}

export function revokeGrant(db: Db, now: Clock, grantId: string): void {
  db.prepare("UPDATE oauth_grants SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL").run(now(), grantId);
  db.prepare("UPDATE oauth_tokens SET revoked_at = ? WHERE grant_id = ? AND revoked_at IS NULL").run(now(), grantId);
}

/** Revokes the grant behind any token (RFC 7009); unknown tokens are ignored. */
export async function revokeToken(db: Db, now: Clock, token: string): Promise<void> {
  const row = db.prepare("SELECT grant_id FROM oauth_tokens WHERE token_hash = ?").get(await hashToken(token)) as
    { grant_id: string } | undefined;
  if (row) revokeGrant(db, now, row.grant_id);
}

export interface Connection {
  grantId: string;
  name: string;
  createdAt: number;
  lastUsedAt: number | null;
}

export function connectionsOf(db: Db, person: PersonId): Connection[] {
  const rows = db.prepare(`SELECT g.id, COALESCE(c.name, g.client_id) AS name, g.created_at, g.last_used_at
    FROM oauth_grants g LEFT JOIN oauth_clients c ON c.client_id = g.client_id
    WHERE g.person_id = ? AND g.revoked_at IS NULL ORDER BY g.created_at DESC`).all(person) as
    { id: string; name: string; created_at: number; last_used_at: number | null }[];
  return rows.map((r) => ({ grantId: r.id, name: r.name, createdAt: r.created_at, lastUsedAt: r.last_used_at }));
}

export function revokeOwnGrant(db: Db, now: Clock, person: PersonId, grantId: string): void {
  const row = db.prepare("SELECT 1 FROM oauth_grants WHERE id = ? AND person_id = ?").get(grantId, person);
  if (row) revokeGrant(db, now, grantId);
}

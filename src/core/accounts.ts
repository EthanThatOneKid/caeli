// Accounts: signing in with GitHub, invite-only sign-up, and invite links.
import type { Db } from "../db/open.ts";
import { transaction } from "../db/open.ts";
import { hashToken, newId, newToken } from "./ids.ts";
import { connect, createPerson } from "./people.ts";
import { CaeliError, type Clock, type PersonId } from "./types.ts";

/** The GitHub account someone signed in with. */
export interface GithubProfile {
  /** GitHub's numeric user id, as text. Logins can change; ids don't. */
  id: string;
  login: string;
  name: string | null;
}

export interface SignInPolicy {
  /** This GitHub login may sign up without an invite. */
  ownerLogin: string;
}

export interface SignInResult {
  personId: PersonId;
  created: boolean;
}

export const INVITE_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Finds the person behind a GitHub account, or creates one. During alpha a
 * new account needs a valid invite, except the owner's.
 */
export async function signInWithGithub(
  db: Db, now: Clock, profile: GithubProfile, policy: SignInPolicy, inviteToken: string | null,
): Promise<SignInResult> {
  const existing = db.prepare("SELECT person_id FROM identities WHERE kind = 'github' AND subject = ?")
    .get(profile.id) as { person_id: PersonId } | undefined;
  if (existing) {
    db.prepare("UPDATE identities SET login = ?, last_used_at = ? WHERE kind = 'github' AND subject = ?")
      .run(profile.login, now(), profile.id);
    if (inviteToken) await acceptInvite(db, now, inviteToken, existing.person_id).catch(() => undefined);
    return { personId: existing.person_id, created: false };
  }
  const isOwner = profile.login.toLowerCase() === policy.ownerLogin.toLowerCase();
  const invite = inviteToken ? await findInvite(db, now, inviteToken) : null;
  if (!isOwner && !invite) {
    throw new CaeliError("forbidden", "Caeli is invite-only for now. Ask someone on Caeli for an invite link.");
  }
  const personId = transaction(db, () => {
    const id = createPerson(db, now, profile.name?.trim() || profile.login);
    db.prepare(`INSERT INTO identities (id, person_id, kind, subject, login, created_at, last_used_at)
      VALUES (?, ?, 'github', ?, ?, ?, ?)`).run(newId(), id, profile.id, profile.login, now(), now());
    return id;
  });
  if (inviteToken && invite) await acceptInvite(db, now, inviteToken, personId);
  return { personId, created: true };
}

export interface InviteView {
  fromId: PersonId;
  fromName: string;
  expiresAt: number;
}

/** Makes a one-time invite link token. Only its hash is stored. */
export async function createInvite(db: Db, now: Clock, from: PersonId, note: string | null = null): Promise<string> {
  const token = newToken();
  db.prepare(`INSERT INTO invites (token_hash, from_id, note, created_at, expires_at)
    VALUES (?, ?, ?, ?, ?)`).run(await hashToken(token), from, note, now(), now() + INVITE_DAYS * DAY_MS);
  return token;
}

/** An unused, unexpired invite, or null. */
export async function findInvite(db: Db, now: Clock, token: string): Promise<InviteView | null> {
  const row = db.prepare(`SELECT i.from_id, p.name, i.expires_at FROM invites i JOIN people p ON p.id = i.from_id
    WHERE i.token_hash = ? AND i.accepted_at IS NULL AND i.expires_at > ?`).get(await hashToken(token), now()) as
    { from_id: PersonId; name: string; expires_at: number } | undefined;
  return row ? { fromId: row.from_id, fromName: row.name, expiresAt: row.expires_at } : null;
}

/** Uses an invite: its sender and `person` become contacts. Returns the sender. */
export async function acceptInvite(db: Db, now: Clock, token: string, person: PersonId): Promise<PersonId> {
  const invite = await findInvite(db, now, token);
  if (!invite) throw new CaeliError("not_found", "That invite has been used or has expired. Ask for a new one.");
  if (invite.fromId === person) throw new CaeliError("invalid", "That's your own invite. Send it to someone else.");
  const tokenHash = await hashToken(token);
  transaction(db, () => {
    const used = db.prepare(`UPDATE invites SET accepted_by = ?, accepted_at = ?
      WHERE token_hash = ? AND accepted_at IS NULL`).run(person, now(), tokenHash);
    if (used.changes !== 1) throw new CaeliError("not_found", "That invite has just been used. Ask for a new one.");
    connect(db, now, invite.fromId, person);
  });
  return invite.fromId;
}

export function personName(db: Db, id: PersonId): string {
  const row = db.prepare("SELECT name FROM people WHERE id = ?").get(id) as { name: string } | undefined;
  return row?.name ?? "Someone";
}

export function renamePerson(db: Db, id: PersonId, name: string): void {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 80) throw new CaeliError("invalid", "Use a name between 1 and 80 characters.");
  db.prepare("UPDATE people SET name = ? WHERE id = ?").run(trimmed, id);
}

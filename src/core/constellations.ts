// Constellations: groups a person names. Only the owner shares to one or
// changes its members, and members must be the owner's contacts.
import type { Db } from "../db/open.ts";
import { newId } from "./ids.ts";
import { isContact, refsFor } from "./people.ts";
import { CaeliError, type Clock, type ConstellationId, type PersonId, type PersonRef } from "./types.ts";

export interface ConstellationView {
  id: ConstellationId;
  name: string;
  members: PersonRef[];
}

export function createConstellation(db: Db, now: Clock, owner: PersonId, name: string): ConstellationId {
  const trimmed = name.trim();
  if (!trimmed) throw new CaeliError("invalid", "A constellation needs a name.");
  const id = newId() as ConstellationId;
  db.prepare("INSERT INTO constellations (id, owner_id, name, created_at) VALUES (?, ?, ?, ?)")
    .run(id, owner, trimmed, now());
  return id;
}

export function setMember(
  db: Db, now: Clock, owner: PersonId, id: ConstellationId, person: PersonId, member: boolean,
): void {
  ownConstellation(db, owner, id);
  if (!member) {
    db.prepare("DELETE FROM constellation_members WHERE constellation_id = ? AND person_id = ?").run(id, person);
    return;
  }
  if (!isContact(db, owner, person)) throw new CaeliError("forbidden", "Only your contacts can join your constellations.");
  db.prepare(`INSERT OR IGNORE INTO constellation_members (constellation_id, person_id, added_at)
    VALUES (?, ?, ?)`).run(id, person, now());
}

export function renameConstellation(db: Db, owner: PersonId, id: ConstellationId, name: string): void {
  ownConstellation(db, owner, id);
  if (!name.trim()) throw new CaeliError("invalid", "A constellation needs a name.");
  db.prepare("UPDATE constellations SET name = ? WHERE id = ?").run(name.trim(), id);
}

export function deleteConstellation(db: Db, now: Clock, owner: PersonId, id: ConstellationId): void {
  ownConstellation(db, owner, id);
  db.prepare("UPDATE constellations SET deleted_at = ? WHERE id = ?").run(now(), id);
}

export function constellationsOf(db: Db, owner: PersonId): ConstellationView[] {
  const rows = db.prepare(`SELECT id, name FROM constellations WHERE owner_id = ? AND deleted_at IS NULL
    ORDER BY name COLLATE NOCASE`).all(owner) as { id: ConstellationId; name: string }[];
  return rows.map((row) => ({ ...row, members: refsFor(db, owner, membersOf(db, row.id)) }));
}

export function membersOf(db: Db, id: ConstellationId): PersonId[] {
  const rows = db.prepare("SELECT person_id FROM constellation_members WHERE constellation_id = ?")
    .all(id) as { person_id: PersonId }[];
  return rows.map((r) => r.person_id);
}

/** A constellation of `owner`'s by id or name. */
export function resolveConstellation(db: Db, owner: PersonId, nameOrId: string): ConstellationId {
  const row = db.prepare(`SELECT id FROM constellations WHERE owner_id = ? AND deleted_at IS NULL
    AND (id = ? OR name = ? COLLATE NOCASE)`).get(owner, nameOrId.trim(), nameOrId.trim()) as
    { id: ConstellationId } | undefined;
  if (!row) throw new CaeliError("not_found", `Nothing saved. You have no constellation called "${nameOrId}".`);
  return row.id;
}

function ownConstellation(db: Db, owner: PersonId, id: ConstellationId): void {
  const row = db.prepare("SELECT owner_id FROM constellations WHERE id = ? AND deleted_at IS NULL").get(id) as
    { owner_id: PersonId } | undefined;
  if (!row || row.owner_id !== owner) throw new CaeliError("not_found", "That constellation isn't yours.");
}

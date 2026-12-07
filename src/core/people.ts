// People, the names others know them by, and resolving names to people.
import type { Db } from "../db/open.ts";
import { newId } from "./ids.ts";
import { CaeliError, type Clock, type PersonId, type PersonRef } from "./types.ts";

export function createPerson(db: Db, now: Clock, name: string): PersonId {
  const id = newId() as PersonId;
  db.prepare("INSERT INTO people (id, name, created_at) VALUES (?, ?, ?)").run(id, name.trim(), now());
  return id;
}

/** Makes two people contacts of each other, each under the other's own name. */
export function connect(db: Db, now: Clock, a: PersonId, b: PersonId): void {
  if (a === b) return;
  const insert = db.prepare(`INSERT OR IGNORE INTO contacts (owner_id, person_id, name, created_at)
    SELECT ?, id, name, ? FROM people WHERE id = ?`);
  insert.run(a, now(), b);
  insert.run(b, now(), a);
}

export function renameContact(db: Db, owner: PersonId, person: PersonId, name: string): void {
  const trimmed = name.trim();
  if (!trimmed) throw new CaeliError("invalid", "A contact needs a name.");
  db.prepare("UPDATE contacts SET name = ? WHERE owner_id = ? AND person_id = ?").run(trimmed, owner, person);
}

export function isContact(db: Db, owner: PersonId, person: PersonId): boolean {
  return db.prepare("SELECT 1 FROM contacts WHERE owner_id = ? AND person_id = ?").get(owner, person) !== undefined;
}

export function contactsOf(db: Db, owner: PersonId): PersonRef[] {
  return db.prepare(`SELECT person_id AS id, name FROM contacts WHERE owner_id = ?
    ORDER BY name COLLATE NOCASE`).all(owner) as PersonRef[];
}

/** People as `viewer` knows them: their contact name, else the person's own. */
export function refsFor(db: Db, viewer: PersonId, ids: PersonId[]): PersonRef[] {
  const name = db.prepare(`SELECT COALESCE(
      (SELECT c.name FROM contacts c WHERE c.owner_id = ? AND c.person_id = p.id), p.name) AS name
    FROM people p WHERE p.id = ?`);
  return ids.map((id) => {
    if (id === viewer) return { id, name: "You" };
    const row = name.get(viewer, id) as { name: string } | undefined;
    return { id, name: row?.name ?? "Someone" };
  });
}

/** Turns contact names (or person ids) into people. Unknown or ambiguous names fail with choices. */
export function resolveContacts(db: Db, owner: PersonId, names: string[]): PersonId[] {
  const byId = db.prepare("SELECT person_id AS id, name FROM contacts WHERE owner_id = ? AND person_id = ?");
  const byName = db.prepare(`SELECT person_id AS id, name FROM contacts WHERE owner_id = ?
    AND (name = ? COLLATE NOCASE OR name LIKE ? || ' %' COLLATE NOCASE)`);
  const out = new Set<PersonId>();
  for (const raw of names) {
    const wanted = raw.trim().replace(/^@/, "");
    const exact = byId.get(owner, wanted) as PersonRef | undefined;
    if (exact) {
      out.add(exact.id);
      continue;
    }
    const matches = byName.all(owner, wanted, wanted) as PersonRef[];
    const full = matches.filter((m) => m.name.toLowerCase() === wanted.toLowerCase());
    const pick = full.length === 1 ? full : matches;
    if (pick.length === 1 && pick[0]) out.add(pick[0].id);
    else if (pick.length === 0) {
      throw new CaeliError("not_found", `Nothing saved. "${wanted}" isn't one of your contacts yet. Send them an invite first.`);
    } else {
      const names = pick.map((m) => m.name).join(" or ");
      throw new CaeliError("ambiguous", `Nothing saved. Which ${wanted}: ${names}?`, pick);
    }
  }
  return [...out];
}

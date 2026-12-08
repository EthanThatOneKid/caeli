// Deleting an account. Everything the person wrote is deleted for good
// (others see "deleted" where it was), they stop reading anything shared with
// them, and their contacts, constellations, invites, sign-in and connected
// apps are removed. Signing in again starts a new account, which needs an invite.
import { transaction } from "../db/open.ts";
import { purge } from "./lifecycle.ts";
import type { PersonId } from "./types.ts";
import { writtenBy } from "./visible.ts";
import type { Core } from "./write.ts";

/** What others see in place of the person's name. */
export const DELETED_NAME = "Deleted account";

export function deleteAccount(core: Core, person: PersonId): void {
  const { db } = core;
  const now = core.now();
  transaction(db, () => {
    for (const id of writtenBy(db, person)) purge(core, id);
    const run = (sql: string, ...params: (string | number)[]) => db.prepare(sql).run(...params);
    run("UPDATE recipients SET removed_at = ? WHERE person_id = ? AND removed_at IS NULL", now, person);
    run("DELETE FROM contacts WHERE owner_id = ? OR person_id = ?", person, person);
    run("DELETE FROM constellation_members WHERE person_id = ?", person);
    run(`DELETE FROM constellation_members WHERE constellation_id IN
      (SELECT id FROM constellations WHERE owner_id = ?)`, person);
    run("UPDATE constellations SET deleted_at = ? WHERE owner_id = ? AND deleted_at IS NULL", now, person);
    run("DELETE FROM invites WHERE from_id = ? AND accepted_by IS NULL", person);
    run("DELETE FROM identities WHERE person_id = ?", person);
    run("DELETE FROM oauth_codes WHERE person_id = ?", person);
    run(`UPDATE oauth_tokens SET revoked_at = ? WHERE revoked_at IS NULL AND grant_id IN
      (SELECT id FROM oauth_grants WHERE person_id = ?)`, now, person);
    run("UPDATE oauth_grants SET revoked_at = ? WHERE person_id = ? AND revoked_at IS NULL", now, person);
    run("UPDATE people SET name = ?, deleted_at = ? WHERE id = ?", DELETED_NAME, now, person);
  });
}

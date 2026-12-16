// Writes that change state: done, trash, restore, delete for good, remove a reader.
import { transaction } from "../db/open.ts";
import { refsFor } from "./people.ts";
import { CaeliError, type PersonId, type PersonRef, type ThoughtId } from "./types.ts";
import { expiredTrash, readVisible, searchRow, stillHeld, thoughtMeta } from "./visible.ts";
import { type Core, type Outcome, previewOf, written } from "./write.ts";

export interface DoneResult {
  done: ThoughtId[];
  /** Authors who will see it's been read. */
  authors: PersonRef[];
}

/** Marks things sent to the viewer as read whole. Their authors see it. */
export function markDone(core: Core, viewer: PersonId, ids: ThoughtId[]): DoneResult {
  const now = core.now();
  const done: ThoughtId[] = [];
  const authors = new Set<PersonId>();
  transaction(core.db, () => {
    for (const id of ids) {
      const meta = thoughtMeta(core.db, viewer, now, id);
      if (!meta || meta.authorId === viewer) continue;
      core.db.prepare(`UPDATE recipients SET done_version = ?, done_at = ?
        WHERE thought_id = ? AND person_id = ?`).run(meta.currentVersion, now, id, viewer);
      done.push(id);
      authors.add(meta.authorId);
    }
  });
  return { done, authors: refsFor(core.db, viewer, [...authors]) };
}

export interface DeleteResult {
  id: ThoughtId;
  /** Until when it can be restored; null when deleted for good. */
  restorableUntil: number | null;
  /** Who could already read it. */
  readers: PersonRef[];
}

/**
 * Moves the viewer's thought to the trash, or deletes it for good. A thought
 * still in its sending hold is deleted for good, since nobody has seen it.
 */
export function deleteThought(core: Core, viewer: PersonId, id: ThoughtId, forGood = false): DeleteResult {
  const now = core.now();
  const meta = thoughtMeta(core.db, viewer, now, id);
  if (!meta || meta.authorId !== viewer || meta.purged) {
    throw new CaeliError("not_found", "Nothing deleted. You can only delete your own thoughts.");
  }
  const [view] = readVisible(core.db, viewer, now, { ids: [id], limit: 1 });
  const readers = (view?.readers ?? []).filter((r) => r.id !== viewer);
  const held = stillHeld(core.db, id, now);
  if (forGood || held) {
    purge(core, id);
    if (held) core.db.prepare("UPDATE recipients SET removed_at = ? WHERE thought_id = ?").run(now, id);
    return { id, restorableUntil: null, readers: held ? [] : readers };
  }
  if (!meta.trashed) core.db.prepare("UPDATE thoughts SET trashed_at = ? WHERE id = ?").run(now, id);
  return { id, restorableUntil: now + core.trashMs, readers };
}

export function restoreThought(core: Core, viewer: PersonId, id: ThoughtId, preview = false): Outcome {
  const meta = thoughtMeta(core.db, viewer, core.now(), id);
  if (!meta || meta.authorId !== viewer || meta.purged) throw new CaeliError("not_found", "Nothing restored. It isn't in your trash.");
  if (!meta.trashed) throw new CaeliError("invalid", "Nothing restored. It isn't in your trash.");
  if (preview) {
    const [view] = readVisible(core.db, viewer, core.now(), { ids: [id], limit: 1 });
    const readers = (view?.readers ?? []).map((r) => r.id).filter((p) => p !== viewer);
    return previewOf(core, viewer, "restore", view?.words ?? null, view?.typedBy ?? null, readers, null);
  }
  core.db.prepare("UPDATE thoughts SET trashed_at = NULL WHERE id = ?").run(id);
  return written(core, viewer, id);
}

/** Takes a reader off the viewer's top thought. They lose it and its replies from now on. */
export function removeReader(core: Core, viewer: PersonId, id: ThoughtId, reader: PersonId): PersonRef {
  const meta = thoughtMeta(core.db, viewer, core.now(), id);
  if (!meta || meta.authorId !== viewer || meta.rootId !== id) {
    throw new CaeliError("not_found", "Nothing changed. You can only remove readers from your own thoughts.");
  }
  const result = core.db.prepare(`UPDATE recipients SET removed_at = ? WHERE thought_id = ?
    AND person_id = ? AND removed_at IS NULL`).run(core.now(), id, reader);
  if (result.changes === 0) throw new CaeliError("not_found", "Nothing changed. They weren't reading it.");
  return refsFor(core.db, viewer, [reader])[0] ?? { id: reader, name: "Someone" };
}

/** Deletes for good whatever has sat in the trash past its time. Returns how many. */
export function purgeExpiredTrash(core: Core): number {
  const ids = expiredTrash(core.db, core.now() - core.trashMs);
  for (const id of ids) purge(core, id);
  return ids.length;
}

/** Deletes a thought's words for good; it stays only as a placeholder. */
export function purge(core: Core, id: ThoughtId): void {
  transaction(core.db, () => {
    core.db.prepare("DELETE FROM thought_versions WHERE thought_id = ?").run(id);
    core.db.prepare("DELETE FROM thought_search WHERE rowid = ?").run(searchRow(core.db, id));
    core.db.prepare("DELETE FROM links WHERE thought_id = ?").run(id);
    core.db.prepare(`UPDATE thoughts SET purged_at = ?, trashed_at = COALESCE(trashed_at, ?)
      WHERE id = ?`).run(core.now(), core.now(), id);
  });
}

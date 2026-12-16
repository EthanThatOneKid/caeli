// The one read path. Every read of thoughts, their words, links, search, or
// recipients goes through this file; scripts/check-reads.ts enforces it.
//
// A viewer can read a thought if they wrote it, or if they are one of its
// recipients (past the sending hold, not removed) AND can read its thread's
// top thought the same way.
import type { Db, SqlValue } from "../db/types.ts";
import { refsFor } from "./people.ts";
import type {
  LinkView, PersonId, ThoughtFilter, ThoughtId, ThoughtView, TypedBy, VersionView,
} from "./types.ts";

/** SQL that is true when `?` (viewer) can read thought `t` (root `r`). Binds viewer, now, viewer, viewer, now. */
const CAN_SEE = `(t.author_id = ? OR (
  EXISTS (SELECT 1 FROM recipients x WHERE x.thought_id = t.id AND x.person_id = ?
          AND x.visible_at <= ? AND x.removed_at IS NULL)
  AND (r.author_id = ? OR EXISTS (SELECT 1 FROM recipients y WHERE y.thought_id = r.id
          AND y.person_id = ? AND y.visible_at <= ? AND y.removed_at IS NULL))))`;

interface Row {
  id: ThoughtId; author_id: PersonId; root_id: ThoughtId; parent_id: ThoughtId | null;
  current_version: number; created_at: number; trashed_at: number | null; purged_at: number | null;
  words: string | null; typed_by: TypedBy | null; constellation: string | null;
  done_version: number | null; sends_at: number | null;
}

export function readVisible(db: Db, viewer: PersonId, now: number, filter: ThoughtFilter): ThoughtView[] {
  const where: string[] = [CAN_SEE];
  const params: SqlValue[] = [viewer, viewer, now, viewer, viewer, now];
  addFilters(filter, viewer, now, where, params);
  const order = filter.rootId ? "(t.id = t.root_id) DESC, t.created_at ASC"
    : filter.waiting ? "t.created_at ASC" : "t.created_at DESC";
  const sql = `SELECT t.id, t.author_id, t.root_id, t.parent_id, t.current_version, t.created_at,
      t.trashed_at, t.purged_at, v.words, v.typed_by, c.name AS constellation, me.done_version,
      (SELECT MIN(s.visible_at) FROM recipients s WHERE s.thought_id = t.id AND s.removed_at IS NULL) AS sends_at
    FROM thoughts t JOIN thoughts r ON r.id = t.root_id
    LEFT JOIN thought_versions v ON v.thought_id = t.id AND v.version = t.current_version
    LEFT JOIN constellations c ON c.id = t.constellation_id
    LEFT JOIN recipients me ON me.thought_id = t.id AND me.person_id = ?
    WHERE ${where.join(" AND ")} ORDER BY ${order} LIMIT ?`;
  const rows = db.prepare(sql).all(viewer, ...params, Math.min(filter.limit, 200)) as Row[];
  return rows.map((row) => toView(db, viewer, row));
}

function addFilters(f: ThoughtFilter, viewer: PersonId, now: number, where: string[], params: SqlValue[]): void {
  if (f.ids) {
    where.push(`t.id IN (${f.ids.map(() => "?").join(",") || "NULL"})`);
    params.push(...f.ids);
  }
  if (f.rootId) {
    where.push("t.root_id = ?");
    params.push(f.rootId);
  } else if (!f.ids) {
    // Lists leave out deleted thoughts; threads keep them as placeholders.
    where.push("t.purged_at IS NULL");
    where.push(f.trash ? "t.trashed_at IS NOT NULL AND t.author_id = ?" : "t.trashed_at IS NULL");
    if (f.trash) params.push(viewer);
  }
  if (f.waiting) {
    where.push(`t.author_id <> ? AND EXISTS (SELECT 1 FROM recipients w WHERE w.thought_id = t.id
      AND w.person_id = ? AND w.visible_at <= ? AND w.removed_at IS NULL
      AND (w.done_version IS NULL OR w.done_version < t.current_version))`);
    params.push(viewer, viewer, now);
  }
  if (f.topOnly) where.push("t.id = t.root_id");
  if (f.authorId) {
    where.push("t.author_id = ?");
    params.push(f.authorId);
  }
  if (f.before !== undefined) {
    where.push("t.created_at < ?");
    params.push(f.before);
  }
  if (f.after !== undefined) {
    where.push("t.created_at > ?");
    params.push(f.after);
  }
  if (f.text) {
    where.push("t.id IN (SELECT thought_id FROM thought_search WHERE thought_search MATCH ?)");
    params.push(ftsQuery(f.text));
  }
}

function toView(db: Db, viewer: PersonId, row: Row): ThoughtView {
  const mine = row.author_id === viewer;
  const hidden = row.purged_at !== null || (row.trashed_at !== null && !mine);
  const readerIds = [row.author_id, ...recipientIds(db, row.id)];
  return {
    id: row.id,
    author: refsFor(db, viewer, [row.author_id])[0] ?? { id: row.author_id, name: "Someone" },
    rootId: row.root_id,
    replyTo: row.parent_id,
    words: hidden ? null : row.words,
    typedBy: hidden ? null : row.typed_by,
    version: row.current_version,
    edited: row.current_version > 1,
    deleted: hidden,
    trashedAt: mine && row.purged_at === null ? row.trashed_at : null,
    createdAt: row.created_at,
    readers: refsFor(db, viewer, readerIds),
    constellation: row.constellation,
    links: hidden ? [] : linksOf(db, row.id),
    done: mine ? null : row.done_version !== null && row.done_version >= row.current_version,
    sendsAt: row.sends_at,
  };
}

function recipientIds(db: Db, id: ThoughtId): PersonId[] {
  const rows = db.prepare(`SELECT person_id FROM recipients WHERE thought_id = ? AND removed_at IS NULL
    ORDER BY created_at`).all(id) as { person_id: PersonId }[];
  return rows.map((r) => r.person_id);
}

function linksOf(db: Db, id: ThoughtId): LinkView[] {
  return db.prepare("SELECT url, anchor FROM links WHERE thought_id = ? ORDER BY position").all(id) as LinkView[];
}

/** Quotes each word so search input can't use FTS syntax. */
function ftsQuery(text: string): string {
  const words = text.match(/[\p{L}\p{N}']+/gu) ?? [];
  return words.map((w) => `"${w.replace(/"/g, "")}"`).join(" ") || '""';
}

/** Every earlier wording of a thought the viewer can read; empty once deleted. */
export function versionsOf(db: Db, viewer: PersonId, now: number, id: ThoughtId): VersionView[] {
  const [view] = readVisible(db, viewer, now, { ids: [id], limit: 1 });
  if (!view || view.deleted) return [];
  const rows = db.prepare(`SELECT version, words, typed_by, created_at FROM thought_versions
    WHERE thought_id = ? ORDER BY version`).all(id) as
    { version: number; words: string; typed_by: TypedBy; created_at: number }[];
  return rows.map((r) => ({ version: r.version, words: r.words, typedBy: r.typed_by, createdAt: r.created_at }));
}

/** What writes need to know about a thought the viewer can read. */
export interface ThoughtMeta {
  id: ThoughtId;
  authorId: PersonId;
  rootId: ThoughtId;
  rootAuthorId: PersonId;
  currentVersion: number;
  trashed: boolean;
  purged: boolean;
}

export function thoughtMeta(db: Db, viewer: PersonId, now: number, id: ThoughtId): ThoughtMeta | null {
  const row = db.prepare(`SELECT t.id, t.author_id, t.root_id, r.author_id AS root_author_id,
      t.current_version, t.trashed_at, t.purged_at
    FROM thoughts t JOIN thoughts r ON r.id = t.root_id WHERE t.id = ? AND ${CAN_SEE}`)
    .get(id, viewer, viewer, now, viewer, viewer, now) as
    | { id: ThoughtId; author_id: PersonId; root_id: ThoughtId; root_author_id: PersonId;
        current_version: number; trashed_at: number | null; purged_at: number | null }
    | undefined;
  if (!row) return null;
  return {
    id: row.id, authorId: row.author_id, rootId: row.root_id, rootAuthorId: row.root_author_id,
    currentVersion: row.current_version, trashed: row.trashed_at !== null, purged: row.purged_at !== null,
  };
}

/** Everyone who reads a thread: its author and its top thought's current recipients. */
export function threadReaders(db: Db, rootId: ThoughtId): PersonId[] {
  const root = db.prepare("SELECT author_id FROM thoughts WHERE id = ?").get(rootId) as
    { author_id: PersonId } | undefined;
  if (!root) return [];
  return [root.author_id, ...recipientIds(db, rootId)];
}

/** True when the thought has recipients and none can see it yet (still in its sending hold). */
export function stillHeld(db: Db, id: ThoughtId, now: number): boolean {
  const row = db.prepare(`SELECT COUNT(*) AS n, SUM(visible_at <= ?) AS seen FROM recipients
    WHERE thought_id = ? AND removed_at IS NULL`).get(now, id) as { n: number; seen: number | null };
  return row.n > 0 && (row.seen ?? 0) === 0;
}

/**
 * A thought's row in the search index, which is its own rowid, so changing
 * or removing its words never scans the index.
 */
export function searchRow(db: Db, id: ThoughtId): number {
  const row = db.prepare("SELECT rowid AS n FROM thoughts WHERE id = ?").get(id) as { n: number } | undefined;
  if (!row) throw new Error(`No thought ${id}`);
  return row.n;
}

/** Thoughts whose time in the trash has run out. */
export function expiredTrash(db: Db, cutoff: number): ThoughtId[] {
  const rows = db.prepare(`SELECT id FROM thoughts WHERE trashed_at IS NOT NULL AND trashed_at <= ?
    AND purged_at IS NULL`).all(cutoff) as { id: ThoughtId }[];
  return rows.map((r) => r.id);
}

/** Recipients newly visible in (from, to]: who to tell when a hold ends. */
export function newlyVisible(db: Db, from: number, to: number): { thoughtId: ThoughtId; personId: PersonId }[] {
  const rows = db.prepare(`SELECT thought_id, person_id FROM recipients WHERE removed_at IS NULL
    AND visible_at > ? AND visible_at <= ?`).all(from, to) as { thought_id: ThoughtId; person_id: PersonId }[];
  return rows.map((r) => ({ thoughtId: r.thought_id, personId: r.person_id }));
}

/** Every thought a person wrote that isn't deleted for good yet. */
export function writtenBy(db: Db, person: PersonId): ThoughtId[] {
  const rows = db.prepare("SELECT id FROM thoughts WHERE author_id = ? AND purged_at IS NULL").all(person) as
    { id: ThoughtId }[];
  return rows.map((r) => r.id);
}

/** The next time after `after` that a hold ends and someone new can read a thought, or null. */
export function nextVisibleAt(db: Db, after: number): number | null {
  const row = db.prepare(`SELECT MIN(visible_at) AS at FROM recipients WHERE removed_at IS NULL
    AND visible_at > ?`).get(after) as { at: number | null } | undefined;
  return row?.at ?? null;
}

/** When the thought that has sat longest in the trash went in, or null if the trash is empty. */
export function oldestTrashedAt(db: Db): number | null {
  const row = db.prepare(`SELECT MIN(trashed_at) AS at FROM thoughts WHERE trashed_at IS NOT NULL
    AND purged_at IS NULL`).get() as { at: number | null } | undefined;
  return row?.at ?? null;
}

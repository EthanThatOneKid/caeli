// Writes that add words: save, reply, edit. Each can preview instead of
// writing; a preview names exactly who would read it and when.
import { type Db, transaction } from "../db/open.ts";
import { membersOf, resolveConstellation } from "./constellations.ts";
import { newId } from "./ids.ts";
import { refsFor, resolveContacts } from "./people.ts";
import {
  CaeliError, type Clock, type ConstellationId, type LinkPart, type PersonId, type PersonRef,
  type ThoughtId, type ThoughtView, type TypedBy,
} from "./types.ts";
import { readVisible, searchRow, threadReaders, thoughtMeta } from "./visible.ts";

export interface Core {
  db: Db;
  now: Clock;
  /** Sending hold for new readers, in milliseconds. */
  holdMs: number;
  /** Time in the trash before deleting for good, in milliseconds. */
  trashMs: number;
}

export type Action = "save" | "reply" | "edit" | "done" | "delete" | "restore" | "remove_reader";

export interface Preview {
  action: Action;
  words: string | null;
  typedBy: TypedBy | null;
  /** Everyone who would read it, the viewer included. */
  readers: PersonRef[];
  /** When new readers would see it and be told; null if nobody new. */
  sendsAt: number | null;
}

export type Outcome = { kind: "preview"; preview: Preview } | { kind: "written"; thought: ThoughtView };

export interface SaveInput {
  words: string;
  typedBy: TypedBy;
  to?: string[];
  constellation?: string;
  links?: LinkPart[];
  preview?: boolean;
}

export const MAX_WORDS = 20_000;

export function save(core: Core, viewer: PersonId, input: SaveInput): Outcome {
  const words = checkWords(input.words);
  const links = checkLinks(input.links ?? [], words);
  if (input.to?.length && input.constellation) {
    throw new CaeliError("invalid", "Nothing saved. Share with people or a constellation, not both.");
  }
  let constellationId: ConstellationId | null = null;
  let readers: PersonId[] = [];
  if (input.to?.length) readers = resolveContacts(core.db, viewer, input.to);
  if (input.constellation) {
    constellationId = resolveConstellation(core.db, viewer, input.constellation);
    readers = membersOf(core.db, constellationId);
  }
  readers = readers.filter((id) => id !== viewer);
  const sendsAt = readers.length ? core.now() + core.holdMs : null;
  if (input.preview) return preview(core, viewer, "save", words, input.typedBy, readers, sendsAt);
  const id = newId() as ThoughtId;
  transaction(core.db, () => {
    insertThought(core, { id, author: viewer, rootId: id, parentId: null, constellationId });
    addVersion(core, id, 1, words, input.typedBy);
    addLinks(core.db, id, links);
    addRecipients(core, id, readers, sendsAt ?? core.now());
  });
  return written(core, viewer, id);
}

export interface ReplyInput {
  replyTo: ThoughtId;
  words: string;
  typedBy: TypedBy;
  links?: LinkPart[];
  preview?: boolean;
}

export function reply(core: Core, viewer: PersonId, input: ReplyInput): Outcome {
  const words = checkWords(input.words);
  const links = checkLinks(input.links ?? [], words);
  const parent = thoughtMeta(core.db, viewer, core.now(), input.replyTo);
  if (!parent || parent.purged) throw new CaeliError("not_found", "Nothing sent. That thought isn't there.");
  const readers = threadReaders(core.db, parent.rootId).filter((id) => id !== viewer);
  const sendsAt = readers.length ? core.now() + core.holdMs : null;
  if (input.preview) return preview(core, viewer, "reply", words, input.typedBy, readers, sendsAt);
  const id = newId() as ThoughtId;
  transaction(core.db, () => {
    insertThought(core, { id, author: viewer, rootId: parent.rootId, parentId: parent.id, constellationId: null });
    addVersion(core, id, 1, words, input.typedBy);
    addLinks(core.db, id, links);
    addRecipients(core, id, readers, sendsAt ?? core.now());
  });
  return written(core, viewer, id);
}

export interface EditInput {
  id: ThoughtId;
  words: string;
  typedBy: TypedBy;
  preview?: boolean;
}

/** Adds a new wording. Earlier ones stay readable, and readers who were done see it again. */
export function edit(core: Core, viewer: PersonId, input: EditInput): Outcome {
  const words = checkWords(input.words);
  const meta = thoughtMeta(core.db, viewer, core.now(), input.id);
  if (!meta || meta.authorId !== viewer) throw new CaeliError("not_found", "Nothing changed. You can only edit your own thoughts.");
  if (meta.trashed || meta.purged) throw new CaeliError("invalid", "Nothing changed. Restore it from your trash first.");
  const [current] = readVisible(core.db, viewer, core.now(), { ids: [input.id], limit: 1 });
  const readers = (current?.readers ?? []).map((r) => r.id).filter((id) => id !== viewer);
  if (input.preview) return preview(core, viewer, "edit", words, input.typedBy, readers, null);
  transaction(core.db, () => {
    const version = meta.currentVersion + 1;
    addVersion(core, input.id, version, words, input.typedBy);
    core.db.prepare("UPDATE thoughts SET current_version = ? WHERE id = ?").run(version, input.id);
  });
  return written(core, viewer, input.id);
}

interface NewThought {
  id: ThoughtId;
  author: PersonId;
  rootId: ThoughtId;
  parentId: ThoughtId | null;
  constellationId: ConstellationId | null;
}

function insertThought(core: Core, t: NewThought): void {
  core.db.prepare(`INSERT INTO thoughts (id, author_id, root_id, parent_id, constellation_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?)`).run(t.id, t.author, t.rootId, t.parentId, t.constellationId, core.now());
}

function addVersion(core: Core, id: ThoughtId, version: number, words: string, typedBy: TypedBy): void {
  core.db.prepare(`INSERT INTO thought_versions (thought_id, version, words, typed_by, created_at)
    VALUES (?, ?, ?, ?, ?)`).run(id, version, words, typedBy, core.now());
  const row = searchRow(core.db, id);
  core.db.prepare("DELETE FROM thought_search WHERE rowid = ?").run(row);
  core.db.prepare("INSERT INTO thought_search (rowid, words, thought_id) VALUES (?, ?, ?)").run(row, words, id);
}

function addRecipients(core: Core, id: ThoughtId, readers: PersonId[], visibleAt: number): void {
  const insert = core.db.prepare(`INSERT INTO recipients (thought_id, person_id, created_at, visible_at)
    VALUES (?, ?, ?, ?)`);
  for (const person of readers) insert.run(id, person, core.now(), visibleAt);
}

function addLinks(db: Db, id: ThoughtId, links: LinkPart[]): void {
  const insert = db.prepare("INSERT INTO links (thought_id, position, url, anchor) VALUES (?, ?, ?, ?)");
  links.forEach((link, i) => insert.run(id, i, link.url, link.anchor ?? null));
}

function checkWords(words: string): string {
  if (typeof words !== "string" || !words.trim()) throw new CaeliError("invalid", "Nothing saved. There are no words.");
  if (words.length > MAX_WORDS) throw new CaeliError("invalid", `Nothing saved. Keep it under ${MAX_WORDS} characters.`);
  return words;
}

function checkLinks(links: LinkPart[], words: string): LinkPart[] {
  if (links.length > 20) throw new CaeliError("invalid", "Nothing saved. Up to 20 links.");
  for (const link of links) {
    let url: URL;
    try {
      url = new URL(link.url);
    } catch {
      throw new CaeliError("invalid", `Nothing saved. "${link.url}" isn't a web address.`);
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      throw new CaeliError("invalid", "Nothing saved. Links must start with https:// or http://.");
    }
    if (link.anchor && !words.includes(link.anchor)) {
      throw new CaeliError("invalid", `Nothing saved. "${link.anchor}" isn't in the words.`);
    }
  }
  return links;
}

function preview(
  core: Core, viewer: PersonId, action: Action, words: string | null, typedBy: TypedBy | null,
  readers: PersonId[], sendsAt: number | null,
): Outcome {
  return {
    kind: "preview",
    preview: { action, words, typedBy, readers: refsFor(core.db, viewer, [viewer, ...readers]), sendsAt },
  };
}

export function written(core: Core, viewer: PersonId, id: ThoughtId): Outcome {
  const [thought] = readVisible(core.db, viewer, core.now(), { ids: [id], limit: 1 });
  if (!thought) throw new CaeliError("not_found", "That thought isn't there.");
  return { kind: "written", thought };
}

export { preview as previewOf };

// What the connector returns: snake_case, ISO dates, a link to each thought.
import type { PersonRef, ThoughtView, TypedBy, VersionView } from "../core/types.ts";
import type { Preview } from "../core/write.ts";

export interface McpThought {
  id: string;
  author: PersonRef;
  reply_to: string | null;
  url: string;
  /** Newest wording exactly as stored; null if deleted. */
  words: string | null;
  typed_by: TypedBy | null;
  edited: boolean;
  deleted: boolean;
  created_at: string;
  /** Everyone who can read it, the author included. */
  readers: PersonRef[];
  constellation: string | null;
  links: { url: string; anchor: string | null }[];
  /** The viewer's own read state; null for the author. */
  done: boolean | null;
  /** When its readers are told, if that's still ahead. */
  sends_at: string | null;
}

export interface McpPreview {
  preview: true;
  action: Preview["action"];
  words: string | null;
  typed_by: TypedBy | null;
  readers: PersonRef[];
  sends_at: string | null;
  summary: string;
}

export const iso = (ms: number | null): string | null => (ms === null ? null : new Date(ms).toISOString());

export function thoughtJson(t: ThoughtView, origin: string, now: number): McpThought {
  return {
    id: t.id,
    author: t.author,
    reply_to: t.replyTo,
    url: `${origin}/t/${t.rootId}#t-${t.id}`,
    words: t.words,
    typed_by: t.typedBy,
    edited: t.edited,
    deleted: t.deleted,
    created_at: iso(t.createdAt) as string,
    readers: t.readers,
    constellation: t.constellation,
    links: t.links,
    done: t.done,
    sends_at: t.sendsAt !== null && t.sendsAt > now ? iso(t.sendsAt) : null,
  };
}

export function versionJson(v: VersionView) {
  return { version: v.version, words: v.words, typed_by: v.typedBy, created_at: iso(v.createdAt) };
}

export function previewJson(p: Preview, summary: string): McpPreview {
  return {
    preview: true, action: p.action, words: p.words, typed_by: p.typedBy, readers: p.readers,
    sends_at: iso(p.sendsAt), summary,
  };
}

/** "Mia", "Mia and Sam", "Mia, Sam and Lee". */
export function names(people: PersonRef[]): string {
  const n = people.map((p) => p.name);
  return n.length <= 1 ? (n[0] ?? "") : `${n.slice(0, -1).join(", ")} and ${n[n.length - 1]}`;
}

/** Readers other than the viewer ("You"). */
export function others(readers: PersonRef[]): PersonRef[] {
  return readers.filter((r) => r.name !== "You");
}

export function shareSummary(readers: PersonRef[], sendsAt: number | null, now: number, done: "will" | "would"): string {
  const to = others(readers);
  if (!to.length) return done === "will" ? "Saved. Only you can read it." : "Only you would read it.";
  const wait = sendsAt && sendsAt > now ? ` in ${Math.max(1, Math.round((sendsAt - now) / 60_000))} minute(s)` : "";
  return done === "will"
    ? `Sharing with ${names(to)}${wait}. Until then it can be deleted and nobody sees it.`
    : `${names(to)} would read it${wait ? `, told${wait}` : ""}.`;
}

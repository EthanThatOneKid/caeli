// Shared names for Caeli's core. See docs/plan.md for the model.

export type PersonId = string & { readonly brand: "PersonId" };
export type ThoughtId = string & { readonly brand: "ThoughtId" };
export type ConstellationId = string & { readonly brand: "ConstellationId" };

/** Who composed the words: the person, or an assistant on their behalf. */
export type TypedBy = "person" | "assistant";

/** Milliseconds since the epoch. Injected so tests control time. */
export type Clock = () => number;

/** A person as the viewer knows them: their contact name if they have one. */
export interface PersonRef {
  id: PersonId;
  name: string;
}

export interface LinkView {
  url: string;
  /** Exact words in the thought the link sits on, if any. */
  anchor: string | null;
}

export interface LinkPart {
  url: string;
  anchor?: string;
}

export interface ThoughtView {
  id: ThoughtId;
  author: PersonRef;
  rootId: ThoughtId;
  replyTo: ThoughtId | null;
  /** Newest words exactly as stored; null once deleted (or trashed, for readers). */
  words: string | null;
  typedBy: TypedBy | null;
  version: number;
  edited: boolean;
  /** True for readers once the author trashed or deleted it. */
  deleted: boolean;
  /** Set for the author while it sits in their trash. */
  trashedAt: number | null;
  createdAt: number;
  /** Everyone who can read it, author first. */
  readers: PersonRef[];
  constellation: string | null;
  links: LinkView[];
  /** The viewer's own state: true when done with this version; null for the author. */
  done: boolean | null;
  /** When readers see it and are told; null for a private thought. */
  sendsAt: number | null;
}

export interface VersionView {
  version: number;
  words: string;
  typedBy: TypedBy;
  createdAt: number;
}

/** What to read. Every field narrows. */
export interface ThoughtFilter {
  ids?: ThoughtId[];
  /** A whole thread, root first, then replies oldest first. */
  rootId?: ThoughtId;
  /** Only things sent to the viewer that they are not done with. */
  waiting?: boolean;
  /** Only the viewer's own thoughts in their trash. */
  trash?: boolean;
  text?: string;
  authorId?: PersonId;
  /** Only top thoughts, no replies. */
  topOnly?: boolean;
  before?: number;
  /** Only thoughts created after this time (oldest-first paging). */
  after?: number;
  limit: number;
}

/** A failure the person should see, in plain words. */
export type CaeliErrorCode = "not_found" | "forbidden" | "invalid" | "ambiguous";

export class CaeliError extends Error {
  readonly code: CaeliErrorCode;
  /** For an ambiguous name: the people it could mean. */
  readonly choices: PersonRef[];

  constructor(code: CaeliErrorCode, message: string, choices: PersonRef[] = []) {
    super(message);
    this.code = code;
    this.choices = choices;
  }
}

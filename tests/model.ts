// An independent model of who reads what, written from the rules in
// docs/plan.md rather than from the SQL. model.test.ts runs random operations
// against both and compares.
import type { PersonId, ThoughtId } from "../src/core/types.ts";

/** One person on a thought: when they see it, whether they were taken off, and what they've read. */
export interface ModelRecipient {
  visibleAt: number;
  removed: boolean;
  /** The version they marked done, if any. */
  doneVersion: number | null;
}

export interface ModelThought {
  id: ThoughtId;
  author: PersonId;
  root: ThoughtId;
  words: string[];
  trashedAt: number | null;
  purged: boolean;
  recipients: Map<PersonId, ModelRecipient>;
}

/** What a person should see of one thought. */
export interface Seen {
  words: string | null;
  deleted: boolean;
  readers: PersonId[];
}

export class Model {
  thoughts = new Map<ThoughtId, ModelThought>();

  get(id: ThoughtId): ModelThought {
    const t = this.thoughts.get(id);
    if (!t) throw new Error(`model has no thought ${id}`);
    return t;
  }

  /** A reader who can see it now: sent to them, hold over, not taken off. */
  private reads(t: ModelThought, viewer: PersonId, now: number): boolean {
    const r = t.recipients.get(viewer);
    return r !== undefined && !r.removed && r.visibleAt <= now;
  }

  canSee(viewer: PersonId, t: ModelThought, now: number): boolean {
    if (t.author === viewer) return true;
    const root = this.get(t.root);
    return this.reads(t, viewer, now) && (root.author === viewer || this.reads(root, viewer, now));
  }

  /** Author plus everyone not taken off, held or not. */
  readers(t: ModelThought): PersonId[] {
    return [t.author, ...[...t.recipients].filter(([, r]) => !r.removed).map(([p]) => p)];
  }

  seen(viewer: PersonId, t: ModelThought): Seen {
    const hidden = t.purged || (t.trashedAt !== null && t.author !== viewer);
    return { words: hidden ? null : t.words.at(-1) ?? null, deleted: hidden, readers: this.readers(t).sort() };
  }

  /** The home list: visible, not deleted, not in the trash. */
  list(viewer: PersonId, now: number): ThoughtId[] {
    return this.ids((t) => !t.purged && t.trashedAt === null && this.canSee(viewer, t, now));
  }

  trash(viewer: PersonId): ThoughtId[] {
    return this.ids((t) => t.author === viewer && !t.purged && t.trashedAt !== null);
  }

  /** Sent to the viewer, visible, and not read in its newest wording. */
  waiting(viewer: PersonId, now: number): ThoughtId[] {
    return this.ids((t) => {
      if (t.author === viewer || t.purged || t.trashedAt !== null || !this.canSee(viewer, t, now)) return false;
      const done = t.recipients.get(viewer)?.doneVersion ?? null;
      return done === null || done < t.words.length;
    });
  }

  /** True when it has readers and none can see it yet. */
  held(t: ModelThought, now: number): boolean {
    const live = [...t.recipients.values()].filter((r) => !r.removed);
    return live.length > 0 && live.every((r) => r.visibleAt > now);
  }

  private ids(keep: (t: ModelThought) => boolean): ThoughtId[] {
    return [...this.thoughts.values()].filter(keep).map((t) => t.id).sort();
  }
}

// Live updates. A socket only ever carries an event and an id; the page then
// fetches through the one read path, so nothing private rides the socket.
import type { PersonId, ThoughtId } from "../core/types.ts";

export interface LiveEvent {
  type: "thought" | "done";
  id: ThoughtId;
}

/** Where live sockets are kept. Production: src/worker/live.ts. */
export interface Live {
  /** Tells every open page of `person` that something changed. */
  notify(person: PersonId, event: LiveEvent): void;
  /** Accepts a WebSocket upgrade for `person`; returns the 101 response. */
  open(person: PersonId, request: Request): Response;
}

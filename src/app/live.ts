// Live updates. A socket only ever carries an event and an id; the page then
// fetches through the one read path, so nothing private rides the socket.
import type { PersonId, ThoughtId } from "../core/types.ts";

export interface LiveEvent {
  type: "thought" | "done";
  id: ThoughtId;
}

/** The part of a WebSocket the hub needs. */
export interface LiveSocket {
  send(data: string): void;
  readyState: number;
}

export class LiveHub {
  #sockets = new Map<PersonId, Set<LiveSocket>>();

  add(person: PersonId, socket: LiveSocket): () => void {
    let set = this.#sockets.get(person);
    if (!set) this.#sockets.set(person, (set = new Set()));
    set.add(socket);
    return () => {
      set.delete(socket);
      if (set.size === 0) this.#sockets.delete(person);
    };
  }

  notify(person: PersonId, event: LiveEvent): void {
    for (const socket of this.#sockets.get(person) ?? []) {
      if (socket.readyState !== 1) continue;
      try {
        socket.send(JSON.stringify(event));
      } catch {
        // A closing socket; its close handler removes it.
      }
    }
  }

  get size(): number {
    return this.#sockets.size;
  }
}

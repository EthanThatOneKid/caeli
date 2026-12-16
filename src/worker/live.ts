// Live sockets held by the Durable Object with the hibernation API: the
// object can sleep while pages stay connected, and each socket is tagged with
// its person so notify() finds theirs without keeping a map in memory.
import type { Live, LiveEvent } from "../app/live.ts";
import type { PersonId } from "../core/types.ts";

export class HibernatingLive implements Live {
  #ctx: DurableObjectState;

  constructor(ctx: DurableObjectState) {
    this.#ctx = ctx;
  }

  open(person: PersonId, _request: Request): Response {
    const { 0: client, 1: server } = new WebSocketPair();
    this.#ctx.acceptWebSocket(server, [person]);
    return new Response(null, { status: 101, webSocket: client });
  }

  notify(person: PersonId, event: LiveEvent): void {
    const data = JSON.stringify(event);
    for (const socket of this.#ctx.getWebSockets(person)) {
      try {
        socket.send(data);
      } catch {
        // Closing already; the runtime drops it.
      }
    }
  }
}

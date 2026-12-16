// A Live for tests: records what each person would be told.
import type { Live, LiveEvent } from "../src/app/live.ts";
import type { PersonId } from "../src/core/types.ts";

export class RecordingLive implements Live {
  readonly events: { person: PersonId; event: LiveEvent }[] = [];

  notify(person: PersonId, event: LiveEvent): void {
    this.events.push({ person, event });
  }

  /** What `person` has been told, oldest first. */
  for(person: PersonId): LiveEvent[] {
    return this.events.filter((e) => e.person === person).map((e) => e.event);
  }

  open(): Response {
    // Node has no WebSocketPair; the workers tests cover real sockets.
    return new Response("live sockets run on Workers", { status: 501 });
  }
}

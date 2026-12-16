// Caeli on Cloudflare. Files under public/ (the /assets/ path) are served by
// Workers static assets before this code runs. Every other request goes to one
// Durable Object, which holds the SQLite database, the live sockets and the
// alarm for background work. One object keeps the app as it was on one
// machine: a single writer, synchronous SQL, transactions that can't interleave.
import { DurableObject } from "cloudflare:workers";
import { buildApp } from "../app/build.ts";
import { createDeps } from "../app/create.ts";
import type { Deps } from "../app/deps.ts";
import { nextRun, runJobs, startAnnouncing } from "../app/jobs.ts";
import { loadConfig } from "../config.ts";
import { durableDb } from "../db/durable.ts";
import { migrate } from "../db/open.ts";
import { httpsRedirect } from "./https.ts";
import { HibernatingLive } from "./live.ts";
import { OBJECT_NAME } from "./object-name.ts";

export class Caeli extends DurableObject<Env> {
  readonly deps: Deps;
  readonly #app: ReturnType<typeof buildApp>;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const db = durableDb(ctx.storage);
    migrate(db);
    this.deps = createDeps(loadConfig(envReader(env)), db, new HibernatingLive(ctx));
    startAnnouncing(this.deps);
    this.#app = buildApp(this.deps);
  }

  override async fetch(request: Request): Promise<Response> {
    const response = await this.#app.fetch(request);
    await this.schedule();
    return response;
  }

  override async alarm(): Promise<void> {
    runJobs(this.deps);
    // The alarm that is running counts as unset, so set the next one outright.
    const next = nextRun(this.deps);
    if (next !== null) await this.ctx.storage.setAlarm(next);
  }

  /** Pages never send on the live socket; anything they do send is ignored. */
  override webSocketMessage(): void {}

  /** Sets the alarm for when work is next due, if that's sooner than the alarm already set. */
  async schedule(): Promise<void> {
    const next = nextRun(this.deps);
    if (next === null) return;
    const current = await this.ctx.storage.getAlarm();
    if (current === null || next < current) await this.ctx.storage.setAlarm(next);
  }
}

export default {
  fetch(request, env) {
    const redirect = httpsRedirect(request, env.APP_ENV === "production");
    if (redirect) return redirect;
    // Western North America, near most of Caeli's people (Fly ran it in lax).
    const stub = env.CAELI.get(env.CAELI.idFromName(OBJECT_NAME), { locationHint: "wnam" });
    return stub.fetch(request);
  },
} satisfies ExportedHandler<Env>;

function envReader(env: Env): (name: string) => string | undefined {
  return (name) => {
    const value = (env as unknown as Record<string, unknown>)[name];
    return typeof value === "string" ? value : undefined;
  };
}

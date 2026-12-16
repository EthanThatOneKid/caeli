// The end-to-end stack: the Worker exactly as `wrangler deploy` bundles it
// (.wrangler/dist, from `npm run build`), run by Miniflare with the Workers
// runtime on a real port. Options come from wrangler.jsonc as Wrangler reads
// them: static assets, the SQLite Durable Object, compatibility settings.
// Only development settings change, and GitHub is the fake at the network edge.
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";
import { unstable_getMiniflareWorkerOptions } from "wrangler";
import { fakeGithub } from "../fake-github.ts";

/** Short, so the journey waits for real holds without taking long. */
export const HOLD_MS = 1500;

const BUNDLE = ".wrangler/dist/index.js";

const SECRETS = {
  SESSION_SECRET: "e2e-session-secret-that-is-long-enough",
  GITHUB_CLIENT_ID: "e2e-client",
  GITHUB_CLIENT_SECRET: "e2e-secret",
};

export interface Caeli {
  /** Where this server listens (after a restart it may differ from `origin`). */
  base: string;
  /** PUBLIC_ORIGIN: the OAuth issuer and the origin forms must come from. */
  origin: string;
  mf: Miniflare;
}

/** A port nothing is listening on right now. */
export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : null;
      server.close(() => (port ? resolve(port) : reject(new Error("no port"))));
    });
  });
}

/**
 * Starts Caeli on `port`, keeping its Durable Object storage in `persistDir`,
 * so a second start on the same directory is the same database restarted.
 */
export async function startCaeli(port: number, origin: string, persistDir: string): Promise<Caeli> {
  if (!existsSync(BUNDLE)) throw new Error(`${BUNDLE} is missing: run \`npm run build\` first`);
  // Wrangler checks the required secrets are set before it hands over options.
  Object.assign(process.env, SECRETS);
  // The bundle is one module, so the source-module rules for src/ don't apply.
  const { modulesRules: _rules, ...workerOptions } = unstable_getMiniflareWorkerOptions("wrangler.jsonc").workerOptions;
  const mf = new Miniflare(convertV4MiniflareOptions({
    host: "127.0.0.1",
    port,
    resourcePersistencePath: persistDir,
    workers: [{
      ...workerOptions,
      name: "caeli",
      modules: true,
      scriptPath: BUNDLE,
      bindings: {
        ...(workerOptions.bindings as Record<string, unknown> | undefined),
        ...SECRETS,
        APP_ENV: "test",
        PUBLIC_ORIGIN: origin,
        OWNER_GITHUB_LOGIN: "ana",
        SENDING_HOLD_MS: String(HOLD_MS),
      },
      outboundService: fakeGithub(),
    }],
  }));
  const url = await mf.ready;
  return { base: url.origin, origin, mf };
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Three test projects (README.md, "How it's tested"):
// - unit: the app on Node's built-in SQLite, fast and thorough.
// - workers: the Worker and its Durable Object in workerd, the runtime that
//   runs in production, with GitHub faked at the network edge.
// - e2e: the production bundle on a real port, used over real HTTP and WebSockets.
import { fileURLToPath } from "node:url";
import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";
import { fakeGithub } from "./tests/fake-github.ts";

const root = fileURLToPath(new URL(".", import.meta.url));

// The same module mapping as wrangler.jsonc's "alias", plus Persei's sources
// (tsconfig.json "paths"), so tests load modules as the deploy bundles them.
const alias = [
  { find: /^persei\/(.*)$/, replacement: `${root}.persei/$1` },
  { find: "andromeda:http", replacement: `${root}src/worker/andromeda-http.ts` },
  { find: "https://esm.sh/preact@10.29.8", replacement: "preact" },
  { find: "https://esm.sh/preact-render-to-string@6.8.3?deps=preact@10.29.8", replacement: "preact-render-to-string" },
];
// Settings for the Worker under test, in place of production's. The secrets
// go in process.env, where the plugin looks for wrangler.jsonc's required ones.
const TEST_ENV = {
  APP_ENV: "test",
  PUBLIC_ORIGIN: "http://localhost:8787",
  OWNER_GITHUB_LOGIN: "ana",
  SENDING_HOLD_MS: "300",
};
Object.assign(process.env, {
  SESSION_SECRET: "test-session-secret-that-is-long-enough",
  GITHUB_CLIENT_ID: "test-client",
  GITHUB_CLIENT_SECRET: "test-secret",
});

const jsx = { oxc: { jsx: { runtime: "automatic" as const, importSource: "preact" } } };

export default defineConfig({
  test: {
    projects: [
      {
        ...jsx,
        resolve: { alias },
        test: {
          name: "unit",
          environment: "node",
          include: ["tests/*.test.ts"],
          // The model check runs 25 random histories of 30 steps.
          testTimeout: 60_000,
          // node:sqlite still prints an experimental warning on every run.
          execArgv: ["--disable-warning=ExperimentalWarning"],
        },
      },
      {
        ...jsx,
        resolve: { alias },
        plugins: [
          cloudflareTest({
            wrangler: { configPath: "./wrangler.jsonc" },
            miniflare: {
              bindings: TEST_ENV,
              outboundService: fakeGithub(),
            },
          }),
        ],
        test: { name: "workers", include: ["tests/worker/*.test.ts"], testTimeout: 60_000 },
      },
      {
        test: {
          name: "e2e",
          environment: "node",
          include: ["tests/e2e/*.test.ts"],
          testTimeout: 60_000,
          hookTimeout: 120_000,
        },
      },
    ],
  },
});

import { loadConfig, mcpResource } from "../src/config.ts";
import { assertEquals, assertThrows, test } from "./harness.ts";

const reader = (values: Record<string, string>) => (name: string) => values[name];

test("config: development defaults run on localhost", () => {
  const config = loadConfig(reader({}));
  assertEquals(config.origin, "http://localhost:8080");
  assertEquals(mcpResource(config), "http://localhost:8080/mcp");
  assertEquals(config.sendingHoldMs, 60_000);
});

test("config: production needs its secrets", () => {
  assertThrows(() => loadConfig(reader({ APP_ENV: "production" })), "PUBLIC_ORIGIN");
});

test("config: production origin drops a trailing slash", () => {
  const config = loadConfig(reader({
    APP_ENV: "production",
    PUBLIC_ORIGIN: "https://caeli.etok.me/",
    SESSION_SECRET: "x",
    GITHUB_CLIENT_ID: "id",
    GITHUB_CLIENT_SECRET: "secret",
  }));
  assertEquals(mcpResource(config), "https://caeli.etok.me/mcp");
});

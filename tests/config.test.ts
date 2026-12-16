import { loadConfig, mcpResource } from "../src/config.ts";
import { assertEquals, assertThrows, test } from "./harness.ts";

const reader = (values: Record<string, string>) => (name: string) => values[name];

test("config: development defaults run on localhost", () => {
  const config = loadConfig(reader({}));
  assertEquals(config.origin, "http://localhost:8787");
  assertEquals(mcpResource(config), "http://localhost:8787/mcp");
  assertEquals(config.sendingHoldMs, 60_000);
});

test("config: production needs its secrets", () => {
  assertThrows(() => loadConfig(reader({ APP_ENV: "production" })), "PUBLIC_ORIGIN");
});

test("config: production origin drops a trailing slash", () => {
  const config = loadConfig(reader({
    APP_ENV: "production",
    PUBLIC_ORIGIN: "https://caeli.etok.me/",
    SESSION_SECRET: "x".repeat(32),
    GITHUB_CLIENT_ID: "id",
    GITHUB_CLIENT_SECRET: "secret",
  }));
  assertEquals(mcpResource(config), "https://caeli.etok.me/mcp");
});

test("config: production refuses a short session secret", () => {
  assertThrows(() => loadConfig(reader({
    APP_ENV: "production", PUBLIC_ORIGIN: "https://caeli.etok.me", SESSION_SECRET: "short",
    GITHUB_CLIENT_ID: "id", GITHUB_CLIENT_SECRET: "secret",
  })), "at least 32");
});

test("config: a hold or trash time must be a positive number", () => {
  assertThrows(() => loadConfig(reader({ SENDING_HOLD_MS: "soon" })), "SENDING_HOLD_MS");
  assertThrows(() => loadConfig(reader({ TRASH_DAYS: "0" })), "TRASH_DAYS");
});

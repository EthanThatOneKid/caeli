// Settings from the Worker's environment (wrangler.jsonc vars and secrets).
// Development defaults run on localhost; production refuses to start without
// the values it needs.

/** Reads one environment variable. */
export type EnvReader = (name: string) => string | undefined;

export interface Config {
  production: boolean;
  /** Where people reach Caeli, e.g. https://caeli.etok.me. Also the OAuth issuer. */
  origin: string;
  sessionSecret: string;
  github: { clientId: string; clientSecret: string };
  /** GitHub login that may sign up without an invite. */
  ownerGithubLogin: string;
  /** How long a new share waits before its readers see it, in milliseconds. */
  sendingHoldMs: number;
  /** How long a thought stays in the trash, in milliseconds. */
  trashMs: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function loadConfig(read: EnvReader): Config {
  const production = read("APP_ENV") === "production";
  const need = (name: string, devDefault: string): string => {
    const value = read(name);
    if (value) return value;
    if (production) throw new Error(`${name} is required in production`);
    return devDefault;
  };
  const origin = need("PUBLIC_ORIGIN", "http://localhost:8787").replace(/\/$/, "");
  const sessionSecret = need("SESSION_SECRET", "dev-only-session-secret");
  if (production && sessionSecret.length < 32) throw new Error("SESSION_SECRET must be at least 32 characters");
  return {
    production,
    origin,
    sessionSecret,
    github: {
      clientId: need("GITHUB_CLIENT_ID", ""),
      clientSecret: need("GITHUB_CLIENT_SECRET", ""),
    },
    ownerGithubLogin: read("OWNER_GITHUB_LOGIN") ?? "EthanThatOneKid",
    sendingHoldMs: positive("SENDING_HOLD_MS", read("SENDING_HOLD_MS") ?? "60000"),
    trashMs: positive("TRASH_DAYS", read("TRASH_DAYS") ?? "30") * DAY_MS,
  };
}

function positive(name: string, value: string): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`${name} must be a positive number, not "${value}"`);
  return n;
}

/** The connector's canonical resource URI. */
export function mcpResource(config: Config): string {
  return `${config.origin}/mcp`;
}

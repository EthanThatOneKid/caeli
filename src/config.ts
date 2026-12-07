// Settings from the environment. Development defaults run on localhost;
// production refuses to start without the values it needs.

/** Reads one environment variable. */
export type EnvReader = (name: string) => string | undefined;

export interface Config {
  production: boolean;
  /** Where people reach Caeli, e.g. https://caeli.etok.me. Also the OAuth issuer. */
  origin: string;
  port: number;
  dbPath: string;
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
  const port = Number(read("PORT") ?? "8080");
  const need = (name: string, devDefault: string): string => {
    const value = read(name);
    if (value) return value;
    if (production) throw new Error(`${name} is required in production`);
    return devDefault;
  };
  return {
    production,
    origin: need("PUBLIC_ORIGIN", `http://localhost:${port}`).replace(/\/$/, ""),
    port,
    dbPath: read("DB_PATH") ?? "caeli.sqlite",
    sessionSecret: need("SESSION_SECRET", "dev-only-session-secret"),
    github: {
      clientId: need("GITHUB_CLIENT_ID", ""),
      clientSecret: need("GITHUB_CLIENT_SECRET", ""),
    },
    ownerGithubLogin: read("OWNER_GITHUB_LOGIN") ?? "EthanThatOneKid",
    sendingHoldMs: Number(read("SENDING_HOLD_MS") ?? "60000"),
    trashMs: Number(read("TRASH_DAYS") ?? "30") * DAY_MS,
  };
}

/** The connector's canonical resource URI. */
export function mcpResource(config: Config): string {
  return `${config.origin}/mcp`;
}

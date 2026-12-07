// Caeli's server: wiring only. Behavior lives under src/.
import { env } from "andromeda:process";
import { buildApp } from "./src/app/build.ts";
import { createDeps } from "./src/app/create.ts";
import { startJobs } from "./src/app/jobs.ts";
import { loadConfig } from "./src/config.ts";

const config = loadConfig((name) => env.get(name));
const deps = createDeps(config);
const app = buildApp(deps);
startJobs(deps);

console.log(`Caeli on ${config.origin}`);
await app.listen({ port: config.port, hostname: "0.0.0.0" });

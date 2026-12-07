// Caeli's server: wiring only. Behavior lives under src/.
import { env } from "andromeda:process";
import { App, logger } from "persei";
import { loadConfig } from "./src/config.ts";

const config = loadConfig((name) => env.get(name));
const app = new App();

app.use(logger());
app.get("/healthz", (ctx) => ctx.json({ ok: true }));

console.log(`Caeli on ${config.origin}`);
await app.listen({ port: config.port, hostname: "0.0.0.0" });

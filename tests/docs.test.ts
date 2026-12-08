import { ORIGIN, server } from "./http.ts";
import { assert, assertEquals, test } from "./harness.ts";

test("docs: intro and connectors are public and say how to connect", async () => {
  const b = server().browser();
  const intro = await b.get("/docs");
  assertEquals(intro.status, 200);
  const introHtml = await intro.text();
  assert(introHtml.includes("one minute"), "explains the hold");
  assert(introHtml.includes('href="/docs/connectors"'), "links to connectors");
  const html = await (await b.get("/docs/connectors")).text();
  for (const step of [
    `claude mcp add --transport http caeli ${ORIGIN}/mcp`,
    `codex mcp add caeli --url ${ORIGIN}/mcp`,
    "codex mcp login caeli",
    "Add custom connector",
    "/.well-known/oauth-protected-resource/mcp",
  ]) assert(html.includes(step), `connectors page has: ${step}`);
  assert((await (await b.get("/sign-in")).text()).includes('href="/docs"'), "footer links to docs");
});

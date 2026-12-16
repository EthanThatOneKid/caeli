// Account deletion and the page-wide touches (links, local times, fonts), through the web.
import { existsSync, readFileSync } from "node:fs";
import { save } from "../src/core/write.ts";
import { readVisible } from "../src/core/visible.ts";
import { contactsOf } from "../src/core/people.ts";
import type { PersonId } from "../src/core/types.ts";
import { HOLD } from "./fixtures.ts";
import { server } from "./http.ts";
import { assert, assertEquals, test } from "./harness.ts";

const OWNER = { id: 1, login: "owner", name: "Owner" };
const MIA = { id: 2, login: "mia", name: "Mia" };

async function pair() {
  const s = server();
  const owner = s.browser();
  await owner.signIn(s, OWNER);
  await owner.post("/people/invite");
  const token = (await (await owner.get("/people")).text()).match(/\/invite\/([A-Za-z0-9_-]+)/)?.[1] ?? "";
  const mia = s.browser();
  await mia.get(`/invite/${token}`);
  await mia.signIn(s, MIA);
  const ids = s.deps.core.db.prepare("SELECT id, name FROM people").all() as { id: PersonId; name: string }[];
  const id = (name: string) => ids.find((p) => p.name === name)?.id as PersonId;
  return { s, owner, mia, ownerId: id("Owner"), miaId: id("Mia") };
}

test("web: bare addresses in words are links; every page loads local times", async () => {
  const { s, owner, ownerId } = await pair();
  const out = save(s.deps.core, ownerId, { words: "map: https://example.com/m?x=1. javascript:alert(1)", typedBy: "person" });
  assert(out.kind === "written", "saved");
  const html = await (await owner.get(`/t/${out.thought.id}`)).text();
  assert(html.includes('<a href="https://example.com/m?x=1" rel="noopener noreferrer nofollow ugc">'), "linked");
  assert(!html.includes('href="javascript:'), "never a javascript: link");
  const guest = s.browser();
  for (const [b, path] of [[owner, "/"], [owner, "/people"], [guest, "/sign-in"], [guest, "/privacy"]] as const) {
    const res = await b.get(path);
    assert(res.ok, `${path}: ${res.status}`);
    assert((await res.text()).includes('src="/assets/time.js"'), `${path} loads time.js`);
  }
  // Workers static assets serves public/ (tests/worker checks it over HTTP); here, the files exist.
  const css = readFileSync("public/assets/app.css", "utf8");
  assert(css.includes("/assets/fonts/source-serif-4.woff2"), "the serif is loaded, not left to Georgia");
  for (const url of css.match(/\/assets\/fonts\/[\w-]+\.woff2/g) ?? []) {
    assert(existsSync(`public${url}`), `${url} is in public/`);
  }
});

test("web: deleting an account removes everything it wrote and every tie", async () => {
  const { s, owner, mia, ownerId, miaId } = await pair();
  const core = s.deps.core;
  const hers = save(core, miaId, { words: "from Mia", typedBy: "person", to: ["Owner"] });
  const his = save(core, ownerId, { words: "to Mia", typedBy: "person", to: ["Mia"] });
  assert(hers.kind === "written" && his.kind === "written", "saved");
  s.tick(HOLD);
  assert((await (await mia.get("/people/delete")).text()).includes("can't be undone"), "says what happens");
  assertEquals((await mia.post("/people/delete")).status, 302, "no confirm, no delete");
  assert(readVisible(core.db, miaId, core.now(), { ids: [hers.thought.id], limit: 1 }).length === 1, "still there");
  const gone = await mia.post("/people/delete", { confirm: "delete" });
  assert((await gone.text()).includes("Your account is deleted"), "confirms");
  assertEquals((await mia.get("/people")).status, 302, "signed out");
  const [seen] = readVisible(core.db, ownerId, core.now(), { ids: [hers.thought.id], limit: 1 });
  assertEquals([seen?.deleted, seen?.words], [true, null], "her words are gone for the owner");
  assertEquals(contactsOf(core.db, ownerId), [], "no longer a contact");
  assertEquals(readVisible(core.db, miaId, core.now(), { ids: [his.thought.id], limit: 1 }).length, 0, "she reads nothing");
  assert((await (await owner.get(`/t/${hers.thought.id}`)).text()).includes("deleted this"), "a placeholder");
  const again = s.browser();
  assert((await (await again.signIn(s, MIA)).text()).includes("invite-only"), "signing in again needs an invite");
});

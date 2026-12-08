import { HOLD } from "./fixtures.ts";
import { type Browser, server, type TestServer } from "./http.ts";
import { assert, assertEquals, test } from "./harness.ts";

const OWNER = { id: 1, login: "owner", name: "Owner" };
const MIA = { id: 2, login: "mia", name: "Mia" };

async function pair(): Promise<{ s: TestServer; owner: Browser; mia: Browser; miaId: string }> {
  const s = server();
  s.deps.core.holdMs = HOLD;
  const owner = s.browser();
  await owner.signIn(s, OWNER);
  await owner.post("/people/invite");
  const token = (await (await owner.get("/people")).text()).match(/\/invite\/([A-Za-z0-9_-]+)/)?.[1] ?? "";
  const mia = s.browser();
  await mia.get(`/invite/${token}`);
  await mia.signIn(s, MIA);
  const miaId = (await (await owner.get("/people")).text()).match(/action="\/people\/([a-z0-9]+)\/name"/)?.[1] ?? "";
  assert(miaId, "Mia is a contact");
  return { s, owner, mia, miaId };
}

const text = async (b: Browser, path: string) => (await b.get(path)).text();

test("web: a private thought saves straight away", async () => {
  const { owner, mia } = await pair();
  const res = await owner.post("/write", { words: "note to self", share: "me" });
  assertEquals(res.status, 302);
  assert((await text(owner, "/mine")).includes("note to self"), "in Mine");
  assert(!(await text(mia, "/")).includes("note to self"), "not shared");
});

test("web: sharing shows who reads it first, then holds it a minute", async () => {
  const { s, owner, mia, miaId } = await pair();
  const preview = await (await owner.post("/write", { words: "dinner at 7?", share: "people", to: miaId })).text();
  assert(preview.includes("Share with Mia?"), "names the reader");
  assert(!(await text(owner, "/mine")).includes("dinner at 7?"), "preview saves nothing");
  const saved = await owner.post("/write", { words: "dinner at 7?", share: "people", to: miaId, confirm: "1" });
  const thread = saved.headers.get("location") ?? "";
  const page = await text(owner, thread);
  assert(page.includes("Mia will see it at"), "tells when");
  assert(page.includes('<h1 class="sr-only">Thread</h1>'), "a thread has a heading for screen readers");
  assert(!(await text(mia, "/")).includes("dinner at 7?"), "held");
  s.tick(HOLD);
  const waiting = await text(mia, "/");
  assert(waiting.includes("dinner at 7?"), "arrives after the hold");
  assert(waiting.includes('class="unread" role="img" aria-label="Waiting for you"'), "the unread dot is announced");
  await mia.post(`${thread}/done`);
  assert(!(await text(mia, "/")).includes("dinner at 7?"), "done clears it");
});

test("web: replies, edits, trash and restore", async () => {
  const { s, owner, mia, miaId } = await pair();
  const thread = (await owner.post("/write", { words: "plan?", share: "people", to: miaId, confirm: "1" }))
    .headers.get("location") ?? "";
  s.tick(HOLD);
  await mia.post(`${thread}/reply`, { words: "yes please" });
  s.tick(HOLD);
  assert((await text(owner, thread)).includes("yes please"), "reply reaches the author");
  const id = thread.split("/").pop();
  await owner.post(`${thread}/edit`, { words: "plan for Friday?" });
  assert((await text(mia, thread)).includes("plan for Friday?"), "edit shows");
  assert((await text(mia, `/t/${id}/versions`)).includes("plan?"), "old wording kept");
  await owner.post(`${thread}/delete`);
  assert((await text(mia, thread)).includes("Owner deleted this."), "readers see it deleted");
  assert((await text(owner, "/trash")).includes("plan for Friday?"), "in the trash");
  await owner.post(`${thread}/restore`);
  assert((await text(mia, thread)).includes("plan for Friday?"), "restored");
});

test("web: words are escaped, not run", async () => {
  const { owner } = await pair();
  const res = await owner.post("/write", { words: "<script>alert(1)</script>", share: "me" });
  const html = await text(owner, res.headers.get("location") ?? "");
  assert(!html.includes("<script>alert(1)"), "no raw script");
  assert(html.includes("&lt;script"), "shown as text");
});

test("web: people can't open threads that weren't shared with them", async () => {
  const { s, owner, mia } = await pair();
  const thread = (await owner.post("/write", { words: "private", share: "me" })).headers.get("location") ?? "";
  assertEquals((await mia.get(thread)).status, 404);
  await mia.post(`${thread}/reply`, { words: "sneaky" });
  s.tick(HOLD);
  assert(!(await text(owner, thread)).includes("sneaky"), "no reply got in");
});

test("web: search finds only what you can read", async () => {
  const { s, owner, mia, miaId } = await pair();
  await owner.post("/write", { words: "secret pancake recipe", share: "me" });
  await owner.post("/write", { words: "shared pancake photo", share: "people", to: miaId, confirm: "1" });
  s.tick(HOLD);
  const found = await text(mia, "/search?q=pancake");
  assert(found.includes("shared pancake photo"), "shared one found");
  assert(!found.includes("secret pancake recipe"), "private one hidden");
});

test("web: sharing with people needs someone picked", async () => {
  const { owner } = await pair();
  const res = await owner.post("/write", { words: "x", share: "people" });
  assertEquals(res.status, 400);
  assert((await res.text()).includes("Pick at least one person"), "explains");
});

test("web: the live socket needs sign-in", async () => {
  const s = server();
  assertEquals((await s.browser().get("/live")).status, 401);
});

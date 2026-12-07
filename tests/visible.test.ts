import { createConstellation, setMember } from "../src/core/constellations.ts";
import { deleteThought, markDone, purgeExpiredTrash, removeReader, restoreThought } from "../src/core/lifecycle.ts";
import type { PersonId, ThoughtId, ThoughtView } from "../src/core/types.ts";
import { readVisible, versionsOf } from "../src/core/visible.ts";
import { edit, type Outcome, reply, save } from "../src/core/write.ts";
import { HOLD, TRASH, world, type World } from "./fixtures.ts";
import { assert, assertEquals, assertThrows, test } from "./harness.ts";

function idOf(outcome: Outcome): ThoughtId {
  assert(outcome.kind === "written", "expected a write");
  return outcome.thought.id;
}

function see(w: World, viewer: PersonId, id: ThoughtId): ThoughtView | undefined {
  return readVisible(w.core.db, viewer, w.core.now(), { ids: [id], limit: 1 })[0];
}

function waiting(w: World, viewer: PersonId): ThoughtId[] {
  return readVisible(w.core.db, viewer, w.core.now(), { waiting: true, limit: 50 }).map((t) => t.id);
}

function trio() {
  const w = world();
  const ana = w.person("Ana"), mia = w.person("Mia"), sam = w.person("Sam");
  w.connect(ana, mia);
  w.connect(ana, sam);
  return { w, ana, mia, sam };
}

test("visible: a private thought is the author's alone", () => {
  const { w, ana, mia } = trio();
  const id = idOf(save(w.core, ana, { words: "just mine", typedBy: "person" }));
  assertEquals(see(w, ana, id)?.words, "just mine");
  assertEquals(see(w, mia, id), undefined);
});

test("visible: readers see a share only after the sending hold", () => {
  const { w, ana, mia, sam } = trio();
  const id = idOf(save(w.core, ana, { words: "dinner at 7?", typedBy: "person", to: ["Mia"] }));
  assertEquals(see(w, mia, id), undefined, "hidden during the hold");
  w.tick(HOLD);
  assertEquals(see(w, mia, id)?.words, "dinner at 7?");
  assertEquals(waiting(w, mia), [id]);
  assertEquals(see(w, sam, id), undefined, "not shared with Sam");
});

test("visible: replies reach the whole thread, after their own hold", () => {
  const { w, ana, mia, sam } = trio();
  const root = idOf(save(w.core, ana, { words: "plan?", typedBy: "person", to: ["Mia", "Sam"] }));
  w.tick(HOLD);
  const r = idOf(reply(w.core, mia, { replyTo: root, words: "yes", typedBy: "person" }));
  assertEquals(see(w, sam, r), undefined);
  w.tick(HOLD);
  assertEquals(see(w, sam, r)?.words, "yes");
  assertEquals(see(w, ana, r)?.words, "yes");
  const thread = readVisible(w.core.db, sam, w.core.now(), { rootId: root, limit: 50 });
  assertEquals(thread.map((t) => t.id), [root, r]);
});

test("visible: a removed reader loses the thought and its replies", () => {
  const { w, ana, mia, sam } = trio();
  const root = idOf(save(w.core, ana, { words: "hi both", typedBy: "person", to: ["Mia", "Sam"] }));
  w.tick(HOLD);
  const r = idOf(reply(w.core, sam, { replyTo: root, words: "hey", typedBy: "person" }));
  w.tick(HOLD);
  removeReader(w.core, ana, root, mia);
  assertEquals(see(w, mia, root), undefined);
  assertEquals(see(w, mia, r), undefined);
  assertEquals(see(w, sam, root)?.words, "hi both");
  assertThrows(() => reply(w.core, mia, { replyTo: root, words: "?", typedBy: "person" }), "isn't there");
});

test("visible: an edit keeps earlier wordings and asks done readers again", () => {
  const { w, ana, mia } = trio();
  const id = idOf(save(w.core, ana, { words: "at 7", typedBy: "person", to: ["Mia"] }));
  w.tick(HOLD);
  markDone(w.core, mia, [id]);
  assertEquals(waiting(w, mia), []);
  edit(w.core, ana, { id, words: "at 8", typedBy: "person" });
  assertEquals(waiting(w, mia), [id]);
  assertEquals(versionsOf(w.core.db, mia, w.core.now(), id).map((v) => v.words), ["at 7", "at 8"]);
  assertEquals(see(w, mia, id)?.edited, true);
});

test("visible: trash hides words from readers, and restore brings them back", () => {
  const { w, ana, mia } = trio();
  const id = idOf(save(w.core, ana, { words: "oops", typedBy: "person", to: ["Mia"] }));
  w.tick(HOLD);
  const result = deleteThought(w.core, ana, id);
  assert(result.restorableUntil !== null, "goes to the trash");
  assertEquals(see(w, mia, id)?.deleted, true);
  assertEquals(see(w, mia, id)?.words, null);
  assertEquals(waiting(w, mia), []);
  const trash = readVisible(w.core.db, ana, w.core.now(), { trash: true, limit: 10 });
  assertEquals(trash.map((t) => t.id), [id]);
  restoreThought(w.core, ana, id);
  assertEquals(see(w, mia, id)?.words, "oops");
});

test("visible: deleting during the hold deletes for good, and nobody sees it", () => {
  const { w, ana, mia } = trio();
  const id = idOf(save(w.core, ana, { words: "wrong person", typedBy: "person", to: ["Mia"] }));
  const result = deleteThought(w.core, ana, id);
  assertEquals(result.restorableUntil, null);
  w.tick(HOLD);
  assertEquals(see(w, mia, id), undefined);
  assertEquals(see(w, ana, id)?.deleted, true);
});

test("visible: the trash empties itself after its time", () => {
  const { w, ana } = trio();
  const id = idOf(save(w.core, ana, { words: "old", typedBy: "person" }));
  deleteThought(w.core, ana, id);
  assertEquals(purgeExpiredTrash(w.core), 0);
  w.tick(TRASH);
  assertEquals(purgeExpiredTrash(w.core), 1);
  assertEquals(versionsOf(w.core.db, ana, w.core.now(), id), []);
});

test("visible: constellation readers are fixed when shared", () => {
  const { w, ana, mia, sam } = trio();
  const fam = createConstellation(w.core.db, w.core.now, ana, "Family");
  setMember(w.core.db, w.core.now, ana, fam, mia, true);
  const id = idOf(save(w.core, ana, { words: "for family", typedBy: "person", constellation: "family" }));
  setMember(w.core.db, w.core.now, ana, fam, sam, true);
  w.tick(HOLD);
  assertEquals(see(w, mia, id)?.constellation, "Family");
  assertEquals(see(w, sam, id), undefined, "joined after the share");
});

test("visible: a preview writes nothing and names the readers", () => {
  const { w, ana, mia } = trio();
  const out = save(w.core, ana, { words: "draft", typedBy: "assistant", to: ["mia"], preview: true });
  assert(out.kind === "preview", "preview");
  assertEquals(out.preview.readers.map((r) => r.name), ["You", "Mia"]);
  assertEquals(out.preview.sendsAt, w.core.now() + HOLD);
  w.tick(HOLD);
  assertEquals(waiting(w, mia), []);
});

test("visible: names must be contacts, and ambiguous names ask which", () => {
  const { w, ana } = trio();
  const sam2 = w.person("Sam Ortiz");
  w.connect(ana, sam2);
  assertThrows(() => save(w.core, ana, { words: "x", typedBy: "person", to: ["Zed"] }), "isn't one of your contacts");
  assertThrows(() => save(w.core, ana, { words: "x", typedBy: "person", to: ["sam o"] }), "isn't one of your contacts");
  const id = idOf(save(w.core, ana, { words: "x", typedBy: "person", to: ["Sam Ortiz"] }));
  assertEquals(see(w, ana, id)?.readers.map((r) => r.name), ["You", "Sam Ortiz"]);
});

test("visible: search only finds what the viewer can read", () => {
  const { w, ana, mia, sam } = trio();
  idOf(save(w.core, ana, { words: "secret pancake recipe", typedBy: "person", to: ["Mia"] }));
  w.tick(HOLD);
  const found = (who: PersonId) => readVisible(w.core.db, who, w.core.now(), { text: "pancake", limit: 10 }).length;
  assertEquals(found(mia), 1);
  assertEquals(found(sam), 0);
  assertEquals(found(ana), 1);
});

test("visible: only the author can edit, delete, or remove readers", () => {
  const { w, ana, mia } = trio();
  const id = idOf(save(w.core, ana, { words: "mine", typedBy: "person", to: ["Mia"] }));
  w.tick(HOLD);
  assertThrows(() => edit(w.core, mia, { id, words: "hacked", typedBy: "person" }), "your own");
  assertThrows(() => deleteThought(w.core, mia, id), "your own");
  assertThrows(() => removeReader(w.core, mia, id, ana), "your own");
  assertEquals(see(w, ana, id)?.words, "mine");
});

test("visible: links must sit on the words and be web addresses", () => {
  const { w, ana } = trio();
  assertThrows(() => save(w.core, ana, { words: "see this", typedBy: "person", links: [{ url: "javascript:alert(1)" }] }), "https://");
  assertThrows(() => save(w.core, ana, { words: "see this", typedBy: "person", links: [{ url: "https://a.b", anchor: "that" }] }), "isn't in the words");
  const id = idOf(save(w.core, ana, { words: "see this", typedBy: "person", links: [{ url: "https://a.b", anchor: "this" }] }));
  assertEquals(see(w, ana, id)?.links, [{ url: "https://a.b", anchor: "this" }]);
});

test("visible: a name that fits two contacts saves nothing and asks which", () => {
  const w = world();
  const ana = w.person("Ana"), lee = w.person("Sam Lee"), ortiz = w.person("Sam Ortiz");
  w.connect(ana, lee);
  w.connect(ana, ortiz);
  assertThrows(() => save(w.core, ana, { words: "x", typedBy: "person", to: ["Sam"] }), "Which Sam: Sam Lee or Sam Ortiz?");
});

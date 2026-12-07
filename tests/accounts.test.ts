import { acceptInvite, createInvite, findInvite, INVITE_DAYS, signInWithGithub } from "../src/core/accounts.ts";
import { authorizeUrl, profileFromCode } from "../src/auth/github.ts";
import { contactsOf } from "../src/core/people.ts";
import { world } from "./fixtures.ts";
import { assert, assertEquals, test } from "./harness.ts";

const policy = { ownerLogin: "Owner" };
const gh = (id: string, login: string) => ({ id, login, name: null });

async function rejects(p: Promise<unknown>, includes: string): Promise<void> {
  try {
    await p;
  } catch (error) {
    assert(String((error as Error).message).includes(includes), `threw "${(error as Error).message}"`);
    return;
  }
  throw new Error("expected a rejection");
}

test("accounts: the owner signs up without an invite, once", async () => {
  const w = world();
  const first = await signInWithGithub(w.core.db, w.core.now, gh("1", "owner"), policy, null);
  const again = await signInWithGithub(w.core.db, w.core.now, gh("1", "owner-renamed"), policy, null);
  assertEquals(first.created, true);
  assertEquals(again, { personId: first.personId, created: false });
});

test("accounts: strangers need an invite", async () => {
  const w = world();
  await rejects(signInWithGithub(w.core.db, w.core.now, gh("2", "stranger"), policy, null), "invite-only");
});

test("accounts: an invite signs someone up and makes them contacts", async () => {
  const w = world();
  const { personId: owner } = await signInWithGithub(w.core.db, w.core.now, gh("1", "owner"), policy, null);
  const token = await createInvite(w.core.db, w.core.now, owner);
  const { personId: mia, created } = await signInWithGithub(w.core.db, w.core.now, { id: "3", login: "mia", name: "Mia" }, policy, token);
  assertEquals(created, true);
  assertEquals(contactsOf(w.core.db, owner).map((c) => c.name), ["Mia"]);
  assertEquals(contactsOf(w.core.db, mia).map((c) => c.name), ["owner"]);
  await rejects(signInWithGithub(w.core.db, w.core.now, gh("4", "sam"), policy, token), "invite-only");
});

test("accounts: invites expire, and your own can't be used", async () => {
  const w = world();
  const { personId: owner } = await signInWithGithub(w.core.db, w.core.now, gh("1", "owner"), policy, null);
  const token = await createInvite(w.core.db, w.core.now, owner);
  await rejects(acceptInvite(w.core.db, w.core.now, token, owner), "your own invite");
  w.tick(INVITE_DAYS * 24 * 60 * 60 * 1000);
  assertEquals(await findInvite(w.core.db, w.core.now, token), null);
});

test("accounts: an existing person can accept an invite to connect", async () => {
  const w = world();
  const { personId: a } = await signInWithGithub(w.core.db, w.core.now, gh("1", "owner"), policy, null);
  const token = await createInvite(w.core.db, w.core.now, a);
  const { personId: b } = await signInWithGithub(w.core.db, w.core.now, gh("5", "bo"), policy, token);
  const token2 = await createInvite(w.core.db, w.core.now, b);
  const c = (await signInWithGithub(w.core.db, w.core.now, gh("6", "cy"), policy, token2)).personId;
  const token3 = await createInvite(w.core.db, w.core.now, c);
  await signInWithGithub(w.core.db, w.core.now, gh("1", "owner"), policy, token3);
  assertEquals(contactsOf(w.core.db, a).map((x) => x.name).sort(), ["bo", "cy"]);
});

test("github: the sign-in link asks for no scopes", () => {
  const url = new URL(authorizeUrl({ clientId: "abc", clientSecret: "s", redirectUri: "http://localhost:8080/auth/github/callback" }, "st"));
  assertEquals(url.searchParams.get("scope"), null);
  assertEquals(url.searchParams.get("state"), "st");
});

test("github: a code becomes a profile, and the token isn't kept", async () => {
  const calls: string[] = [];
  const fake = (async (input: string | URL | Request) => {
    const url = String(input);
    calls.push(url);
    if (url.endsWith("/access_token")) return Response.json({ access_token: "t" });
    return Response.json({ id: 42, login: "mia", name: "Mia" });
  }) as typeof fetch;
  const profile = await profileFromCode({ clientId: "a", clientSecret: "b", redirectUri: "r" }, "code", fake);
  assertEquals(profile, { id: "42", login: "mia", name: "Mia" });
  assertEquals(calls.length, 2);
});

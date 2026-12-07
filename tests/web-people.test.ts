import { server } from "./http.ts";
import { assert, assertEquals, test } from "./harness.ts";

const OWNER = { id: 1, login: "owner", name: "Owner" };
const MIA = { id: 2, login: "mia", name: "Mia" };

test("web: privacy and terms are public", async () => {
  const s = server();
  for (const path of ["/privacy", "/terms"]) {
    const res = await s.browser().get(path);
    assertEquals(res.status, 200);
    const html = await res.text();
    assert(html.includes("Alpha draft"), `${path} is marked a draft`);
    assert(html.includes('href="https://github.com/EthanThatOneKid/caeli"'), "footer links to GitHub");
    assert((res.headers.get("content-security-policy") ?? "").includes("frame-ancestors 'none'"), "has a CSP");
  }
});

test("web: pages need sign-in", async () => {
  const s = server();
  const res = await s.browser().get("/people");
  assertEquals(res.status, 302);
  assertEquals(res.headers.get("location"), "/sign-in");
  assertEquals((await s.browser().get("/healthz")).status, 200);
});

test("web: the owner signs in with GitHub", async () => {
  const s = server();
  const b = s.browser();
  const res = await b.signIn(s, OWNER);
  assertEquals(res.headers.get("location"), "/people?welcome=1");
  const people = await (await b.get("/people?welcome=1")).text();
  assert(people.includes("Welcome to Caeli"), "welcome shown");
  assert(people.includes('value="Owner"'), "name filled in");
});

test("web: a stranger without an invite is turned away", async () => {
  const s = server();
  const res = await s.browser().signIn(s, MIA);
  assertEquals(res.status, 403);
  assert((await res.text()).includes("invite-only"), "explains invites");
});

test("web: a forged sign-in state is refused", async () => {
  const s = server();
  const b = s.browser();
  await b.get("/auth/github");
  const res = await b.get("/auth/github/callback?code=c&state=forged");
  assertEquals(res.headers.get("location"), "/sign-in?m=expired");
});

test("web: an invite link signs someone up as a contact", async () => {
  const s = server();
  const owner = s.browser();
  await owner.signIn(s, OWNER);
  await owner.post("/people/invite");
  const page = await (await owner.get("/people")).text();
  const link = page.match(/\/invite\/([A-Za-z0-9_-]+)/)?.[1];
  assert(link, "invite link shown");
  assert(!(await (await owner.get("/people")).text()).includes(link), "shown only once");

  const mia = s.browser();
  assert((await (await mia.get(`/invite/${link}`)).text()).includes("Owner invited you"), "invite page");
  const res = await mia.signIn(s, MIA);
  assertEquals(res.headers.get("location"), "/people?welcome=1");
  assert((await (await mia.get("/people")).text()).includes('value="Owner"'), "Owner is Mia's contact");
  assert((await (await owner.get("/people")).text()).includes('value="Mia"'), "Mia is Owner's contact");
  assertEquals((await s.browser().get(`/invite/${link}`)).status, 404);
});

test("web: constellations only take contacts", async () => {
  const s = server();
  const owner = s.browser();
  await owner.signIn(s, OWNER);
  await owner.post("/constellations", { name: "Family" });
  const page = await (await owner.get("/people")).text();
  const id = page.match(/action="\/constellations\/([a-z0-9]+)"/i)?.[1];
  assert(id, "constellation listed");
  await owner.post(`/constellations/${id}`, { op: "add", person: "NOTACONTACT" });
  assert((await (await owner.get("/people")).text()).includes("Only your contacts"), "refused");
});

test("web: posts from another site are refused", async () => {
  const s = server();
  const b = s.browser();
  await b.signIn(s, OWNER);
  const res = await b.post("/people/invite", {}, "https://evil.example");
  assertEquals(res.status, 403);
});

test("web: sign out ends the session", async () => {
  const s = server();
  const b = s.browser();
  await b.signIn(s, OWNER);
  await b.post("/sign-out");
  assertEquals((await b.get("/people")).headers.get("location"), "/sign-in");
});

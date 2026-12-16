// People: your contacts, the names you use for them, invites, and constellations.
import type { App } from "persei/app.ts";
import { formBody } from "../app/body.ts";
import type { AppContext } from "../app/build.ts";
import type { AppState, Deps } from "../app/deps.ts";
import { createInvite, INVITE_DAYS, personName, renamePerson } from "../core/accounts.ts";
import {
  type ConstellationView, constellationsOf, createConstellation, deleteConstellation, renameConstellation, setMember,
} from "../core/constellations.ts";
import { contactsOf, isContact, renameContact } from "../core/people.ts";
import { CaeliError, type ConstellationId, type PersonId, type PersonRef } from "../core/types.ts";
import { requireViewer } from "./auth.tsx";
import { Page, page } from "./layout.tsx";

export function mountPeople(app: App<AppState>, deps: Deps): void {
  const { db, now } = deps.core;

  app.get("/people", (ctx) => {
    const gate = requireViewer(ctx);
    if (gate) return gate;
    const viewer = ctx.state.viewer as PersonId;
    const invite = takeFlash(ctx, "newInvite");
    const error = takeFlash(ctx, "error");
    return page(ctx, (
      <PeoplePage
        me={personName(db, viewer)}
        contacts={contactsOf(db, viewer)}
        constellations={constellationsOf(db, viewer)}
        inviteUrl={invite ? `${deps.config.origin}/invite/${invite}` : null}
        welcome={ctx.query.has("welcome")}
        connected={ctx.query.has("connected")}
        error={error}
      />
    ));
  });

  app.post("/people/invite", (ctx) =>
    act(ctx, async (viewer) => {
      ctx.state.session.set("newInvite", await createInvite(db, now, viewer));
    }));

  app.post("/people/me", (ctx) =>
    act(ctx, async (viewer, form) => {
      renamePerson(db, viewer, field(form, "name"));
    }));

  app.post("/people/:id/name", (ctx) =>
    act(ctx, async (viewer, form) => {
      const person = ctx.params.id as PersonId;
      if (!isContact(db, viewer, person)) throw new CaeliError("not_found", "They aren't one of your contacts.");
      renameContact(db, viewer, person, field(form, "name"));
    }));

  app.post("/constellations", (ctx) =>
    act(ctx, async (viewer, form) => {
      createConstellation(db, now, viewer, field(form, "name"));
    }));

  app.post("/constellations/:id", (ctx) =>
    act(ctx, async (viewer, form) => {
      const id = ctx.params.id as ConstellationId;
      const op = field(form, "op");
      if (op === "rename") renameConstellation(db, viewer, id, field(form, "name"));
      else if (op === "delete") deleteConstellation(db, now, viewer, id);
      else if (op === "add" || op === "remove") setMember(db, now, viewer, id, field(form, "person") as PersonId, op === "add");
      else throw new CaeliError("invalid", "Unknown change.");
    }));
}

/** Runs a form action for the signed-in person, then returns to /people. */
async function act(ctx: AppContext, fn: (viewer: PersonId, form: URLSearchParams) => Promise<void>): Promise<Response> {
  const gate = requireViewer(ctx);
  if (gate) return gate;
  try {
    await fn(ctx.state.viewer as PersonId, await readForm(ctx));
  } catch (error) {
    if (!(error instanceof CaeliError)) throw error;
    ctx.state.session.set("error", error.message);
  }
  return ctx.redirect("/people");
}

/** Caeli's forms are all URL-encoded, so the body parses without formData(). */
export async function readForm(ctx: AppContext): Promise<URLSearchParams> {
  return formBody(ctx.req);
}

export function field(form: URLSearchParams, name: string): string {
  return form.get(name) ?? "";
}

/** Reads a one-time message from the session and clears it. */
export function takeFlash(ctx: AppContext, key: string): string | null {
  const value = ctx.state.session.get(key);
  if (value === undefined || value === null) return null;
  ctx.state.session.delete(key);
  return typeof value === "string" ? value : null;
}

interface PeopleProps {
  me: string;
  contacts: PersonRef[];
  constellations: ConstellationView[];
  inviteUrl: string | null;
  welcome: boolean;
  connected: boolean;
  error: string | null;
}

function PeoplePage(p: PeopleProps) {
  return (
    <Page title="People" current="/people" signedIn>
      {p.welcome ? <p className="notice">Welcome to Caeli. Check your name below, then invite the people you write to.</p> : null}
      {p.connected ? <p className="notice">You're connected.</p> : null}
      {p.error ? <p className="error" role="alert">{p.error}</p> : null}

      <h1>People</h1>
      <form method="post" action="/people/me" className="actions">
        <label for="me-name">Your name, as your contacts first see it</label>
        <input id="me-name" name="name" value={p.me} maxLength={80} required />
        <button type="submit">Save name</button>
      </form>

      <h2>Invite someone</h2>
      <p className="dusk">An invite link works once and lasts {INVITE_DAYS} days. Whoever opens it becomes your contact.</p>
      {p.inviteUrl
        ? (
          <p className="notice">
            Send this link yourself, to one person: <code className="token">{p.inviteUrl}</code>
          </p>
        )
        : null}
      <form method="post" action="/people/invite">
        <button className="primary" type="submit">Make an invite link</button>
      </form>

      <h2>Contacts</h2>
      {p.contacts.length === 0
        ? <p className="empty">No contacts yet. Invite someone to start.</p>
        : (
          <ul className="plain">
            {p.contacts.map((c) => (
              <li>
                <form method="post" action={`/people/${c.id}/name`} className="actions">
                  <input aria-label="Name you use for them" name="name" value={c.name} maxLength={80} required />
                  <button type="submit">Rename</button>
                </form>
              </li>
            ))}
          </ul>
        )}

      <h2>Constellations</h2>
      <p className="dusk">A constellation is a group you share with together. Only you see it and who's in it.</p>
      {p.constellations.map((c) => <Constellation c={c} contacts={p.contacts} />)}
      <form method="post" action="/constellations" className="actions">
        <input aria-label="New constellation name" name="name" placeholder="Family, Book club…" maxLength={80} required />
        <button type="submit">Add constellation</button>
      </form>

      <h2>Your account</h2>
      <p><a href="/people/delete">Delete my account</a></p>
    </Page>
  );
}

function Constellation({ c, contacts }: { c: ConstellationView; contacts: PersonRef[] }) {
  const memberIds = new Set(c.members.map((m) => m.id));
  const others = contacts.filter((x) => !memberIds.has(x.id));
  return (
    <section className="card">
      <form method="post" action={`/constellations/${c.id}`} className="actions">
        <input type="hidden" name="op" value="rename" />
        <input aria-label="Constellation name" name="name" value={c.name} maxLength={80} required />
        <button type="submit">Rename</button>
      </form>
      <ul className="plain">
        {c.members.map((m) => (
          <li>
            {m.name}
            <form method="post" action={`/constellations/${c.id}`} className="inline">
              <input type="hidden" name="op" value="remove" />
              <input type="hidden" name="person" value={m.id} />
              <button className="link" type="submit">Take out</button>
            </form>
          </li>
        ))}
      </ul>
      <div className="actions">
        {others.length
          ? (
            <form method="post" action={`/constellations/${c.id}`} className="actions">
              <input type="hidden" name="op" value="add" />
              <select aria-label="Contact to add" name="person">
                {others.map((o) => <option value={o.id}>{o.name}</option>)}
              </select>
              <button type="submit">Add</button>
            </form>
          )
          : null}
        <form method="post" action={`/constellations/${c.id}`} className="inline">
          <input type="hidden" name="op" value="delete" />
          <button className="danger" type="submit">Delete constellation</button>
        </form>
      </div>
    </section>
  );
}

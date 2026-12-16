// Writing: a new thought (with a preview of who reads it), replies, edits.
import type { App } from "persei/app.ts";
import type { AppContext } from "../app/build.ts";
import type { AppState, Deps } from "../app/deps.ts";
import { type ConstellationView, constellationsOf } from "../core/constellations.ts";
import { contactsOf } from "../core/people.ts";
import { CaeliError, type PersonId, type PersonRef, type ThoughtId } from "../core/types.ts";
import { edit, MAX_WORDS, type Outcome, type Preview, reply, save } from "../core/write.ts";
import { requireViewer } from "./auth.tsx";
import { Page, page, when } from "./layout.tsx";
import { field, readForm } from "./people.tsx";
import { Words } from "./thought-card.tsx";

interface Draft {
  words: string;
  share: "me" | "people" | "constellation";
  to: string[];
  constellation: string;
}

const EMPTY: Draft = { words: "", share: "me", to: [], constellation: "" };

export function mountWrite(app: App<AppState>, deps: Deps): void {
  const { core } = deps;
  const viewerOf = (ctx: AppContext) => ctx.state.viewer as PersonId;

  app.get("/write", (ctx) => {
    const gate = requireViewer(ctx);
    if (gate) return gate;
    return page(ctx, <WritePage {...options(deps, viewerOf(ctx))} draft={EMPTY} />);
  });

  app.post("/write", async (ctx) => {
    const gate = requireViewer(ctx);
    if (gate) return gate;
    const form = await readForm(ctx);
    const draft: Draft = {
      words: field(form, "words"),
      share: (["me", "people", "constellation"].includes(field(form, "share")) ? field(form, "share") : "me") as Draft["share"],
      to: form.getAll("to"),
      constellation: field(form, "constellation"),
    };
    const confirmed = field(form, "confirm") === "1";
    try {
      if (draft.share === "people" && draft.to.length === 0) throw new CaeliError("invalid", "Pick at least one person, or choose Just me.");
      const outcome = save(core, viewerOf(ctx), {
        words: draft.words,
        typedBy: "person",
        to: draft.share === "people" ? draft.to : undefined,
        constellation: draft.share === "constellation" ? draft.constellation : undefined,
        preview: !confirmed && draft.share !== "me",
      });
      if (outcome.kind === "preview") return page(ctx, <ConfirmPage draft={draft} preview={outcome.preview} />);
      ctx.state.session.set("notice", sentNotice(outcome, core.now()));
      return ctx.redirect(`/t/${outcome.thought.id}`);
    } catch (error) {
      if (!(error instanceof CaeliError)) throw error;
      return page(ctx, <WritePage {...options(deps, viewerOf(ctx))} draft={draft} error={error.message} />, 400);
    }
  });

  app.post("/t/:id/reply", async (ctx) => {
    const gate = requireViewer(ctx);
    if (gate) return gate;
    const form = await readForm(ctx);
    const replyTo = ctx.params.id as ThoughtId;
    try {
      const outcome = reply(core, viewerOf(ctx), { replyTo, words: field(form, "words"), typedBy: "person" });
      if (outcome.kind === "written") {
        ctx.state.session.set("notice", sentNotice(outcome, core.now()));
        return ctx.redirect(`/t/${outcome.thought.rootId}#t-${outcome.thought.id}`);
      }
    } catch (error) {
      if (!(error instanceof CaeliError)) throw error;
      ctx.state.session.set("notice", error.message);
    }
    return ctx.redirect(`/t/${replyTo}`);
  });

  app.post("/t/:id/edit", async (ctx) => {
    const gate = requireViewer(ctx);
    if (gate) return gate;
    const form = await readForm(ctx);
    const id = ctx.params.id as ThoughtId;
    try {
      const outcome = edit(core, viewerOf(ctx), { id, words: field(form, "words"), typedBy: "person" });
      if (outcome.kind === "written") {
        for (const r of outcome.thought.readers) deps.live.notify(r.id, { type: "thought", id });
        ctx.state.session.set("notice", "Saved. Earlier wordings stay readable to everyone who read them.");
        return ctx.redirect(`/t/${outcome.thought.rootId}#t-${id}`);
      }
    } catch (error) {
      if (!(error instanceof CaeliError)) throw error;
      ctx.state.session.set("notice", error.message);
    }
    return ctx.redirect(`/t/${id}`);
  });
}

function sentNotice(outcome: Outcome, now: number): string {
  if (outcome.kind !== "written") return "";
  const t = outcome.thought;
  const others = t.readers.filter((r) => r.id !== t.author.id);
  if (!others.length) return "Saved. Only you can read it.";
  const at = t.sendsAt && t.sendsAt > now ? ` at ${when(t.sendsAt)}` : "";
  return `Saved. ${names(others)} will see it${at}. Until then you can delete it and nobody sees it.`;
}

function names(people: PersonRef[]): string {
  const n = people.map((p) => p.name);
  return n.length <= 1 ? n.join("") : `${n.slice(0, -1).join(", ")} and ${n[n.length - 1]}`;
}

function options(deps: Deps, viewer: PersonId) {
  return { contacts: contactsOf(deps.core.db, viewer), constellations: constellationsOf(deps.core.db, viewer) };
}

interface WriteProps {
  contacts: PersonRef[];
  constellations: ConstellationView[];
  draft: Draft;
  error?: string;
}

function WritePage({ contacts, constellations, draft, error }: WriteProps) {
  return (
    <Page title="Write" current="/write" signedIn>
      <h1>Write</h1>
      {error ? <p className="error" role="alert">{error}</p> : null}
      <form method="post" action="/write">
        <label for="words">Your words</label>
        <textarea id="words" name="words" maxLength={MAX_WORDS} required autofocus>{draft.words}</textarea>
        <fieldset className="card">
          <legend className="label">Who reads it</legend>
          <label><input type="radio" name="share" value="me" checked={draft.share === "me"} /> Just me</label>
          <label>
            <input type="radio" name="share" value="people" checked={draft.share === "people"} disabled={!contacts.length} />{" "}
            People
          </label>
          {contacts.map((c) => (
            <label className="indent">
              <input type="checkbox" name="to" value={c.id} checked={draft.to.includes(c.id)} /> {c.name}
            </label>
          ))}
          <label>
            <input type="radio" name="share" value="constellation" checked={draft.share === "constellation"} disabled={!constellations.length} />{" "}
            A constellation
          </label>
          {constellations.length
            ? (
              <select aria-label="Constellation" name="constellation">
                {constellations.map((c) => <option value={c.id} selected={draft.constellation === c.id}>{c.name}</option>)}
              </select>
            )
            : <p className="dusk"><small>No contacts yet? <a href="/people">Invite someone</a>.</small></p>}
        </fieldset>
        <div className="actions"><button className="primary" type="submit">Next</button></div>
      </form>
    </Page>
  );
}

function ConfirmPage({ draft, preview }: { draft: Draft; preview: Preview }) {
  const others = preview.readers.filter((r) => r.name !== "You");
  return (
    <Page title="Check who reads it" current="/write" signedIn>
      <h1>Share with {names(others)}?</h1>
      <Words words={draft.words} links={[]} large />
      <p className="dusk">
        They'll see it {preview.sendsAt ? `at ${when(preview.sendsAt)}` : "now"}. Until then you can delete it and nobody sees it.
      </p>
      <form method="post" action="/write" className="actions">
        <input type="hidden" name="words" value={draft.words} />
        <input type="hidden" name="share" value={draft.share} />
        {draft.to.map((t) => <input type="hidden" name="to" value={t} />)}
        <input type="hidden" name="constellation" value={draft.constellation} />
        <input type="hidden" name="confirm" value="1" />
        <button className="primary" type="submit">Share</button>
        <a href="/write">Change</a>
      </form>
    </Page>
  );
}

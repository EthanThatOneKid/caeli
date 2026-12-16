// A thread: the top thought and its replies, and what you can do with each.
import type { App } from "persei/app.ts";
import type { AppContext } from "../app/build.ts";
import type { AppState, Deps } from "../app/deps.ts";
import { deleteThought, markDone, removeReader, restoreThought } from "../core/lifecycle.ts";
import { CaeliError, type PersonId, type ThoughtId, type ThoughtView } from "../core/types.ts";
import { readVisible, versionsOf } from "../core/visible.ts";
import { MAX_WORDS } from "../core/write.ts";
import { requireViewer } from "./auth.tsx";
import { Page, page, when } from "./layout.tsx";
import { field, readForm, takeFlash } from "./people.tsx";
import { ThoughtCard, Words } from "./thought-card.tsx";
import { Notice } from "./thoughts.tsx";

export function mountThread(app: App<AppState>, deps: Deps): void {
  const { core } = deps;
  const viewerOf = (ctx: AppContext) => ctx.state.viewer as PersonId;

  app.get("/t/:id", (ctx) => {
    const gate = requireViewer(ctx);
    if (gate) return gate;
    const viewer = viewerOf(ctx);
    const [hit] = readVisible(core.db, viewer, core.now(), { ids: [ctx.params.id as ThoughtId], limit: 1 });
    if (!hit) return page(ctx, <Missing />, 404);
    const thread = readVisible(core.db, viewer, core.now(), { rootId: hit.rootId, limit: 200 });
    return page(ctx, <ThreadPage thread={thread} viewer={viewer} now={core.now()} notice={takeFlash(ctx, "notice")} />);
  });

  app.get("/t/:id/versions", (ctx) => {
    const gate = requireViewer(ctx);
    if (gate) return gate;
    const versions = versionsOf(core.db, viewerOf(ctx), core.now(), ctx.params.id as ThoughtId);
    if (!versions.length) return page(ctx, <Missing />, 404);
    return page(ctx, (
      <Page title="Earlier wordings" signedIn>
        <h1>Every wording</h1>
        <p><a href={`/t/${ctx.params.id}`}>Back</a></p>
        {versions.slice().reverse().map((v) => (
          <article className="card">
            <div className="meta"><span>Version {v.version}</span><span>{when(v.createdAt)}</span></div>
            <Words words={v.words} links={[]} />
          </article>
        ))}
      </Page>
    ));
  });

  const action = (path: string, run: (ctx: AppContext, id: ThoughtId, form: URLSearchParams) => string) =>
    app.post(`/t/:id/${path}`, async (ctx) => {
      const gate = requireViewer(ctx);
      if (gate) return gate;
      const id = ctx.params.id as ThoughtId;
      let back = `/t/${id}`;
      try {
        back = run(ctx, id, await readForm(ctx)) || back;
      } catch (error) {
        if (!(error instanceof CaeliError)) throw error;
        ctx.state.session.set("notice", error.message);
      }
      return ctx.redirect(back);
    });

  action("done", (ctx, id) => {
    const result = markDone(core, viewerOf(ctx), [id]);
    for (const a of result.authors) deps.live.notify(a.id, { type: "done", id });
    return ctx.req.headers.get("referer")?.endsWith("/t/" + id) ? "" : "/";
  });

  action("delete", (ctx, id, form) => {
    const result = deleteThought(core, viewerOf(ctx), id, field(form, "forGood") === "1");
    for (const r of result.readers) deps.live.notify(r.id, { type: "thought", id });
    ctx.state.session.set("notice", result.restorableUntil
      ? `Moved to the trash. You can restore it until ${when(result.restorableUntil)}.`
      : "Deleted for good.");
    return result.restorableUntil ? "/mine" : "/trash";
  });

  action("restore", (ctx, id) => {
    restoreThought(core, viewerOf(ctx), id);
    ctx.state.session.set("notice", "Restored. Its readers can see it again.");
    return "";
  });

  action("remove-reader", (ctx, id, form) => {
    const who = removeReader(core, viewerOf(ctx), id, field(form, "person") as PersonId);
    ctx.state.session.set("notice", `${who.name} can't read this thread anymore, or anything added to it.`);
    return "";
  });
}

interface ThreadProps {
  thread: ThoughtView[];
  viewer: PersonId;
  now: number;
  notice: string | null;
}

function ThreadPage({ thread, viewer, now, notice }: ThreadProps) {
  const root = thread[0];
  if (!root) return <Missing />;
  const iWroteRoot = root.author.id === viewer;
  return (
    <Page title="Thread" signedIn scripts={["/assets/live.js"]}>
      <h1 className="sr-only">Thread</h1>
      <Notice text={notice} />
      {thread.map((t) => (
        <>
          <ThoughtCard t={t} doneButton now={now} />
          {t.author.id === viewer && !t.deleted ? <OwnActions t={t} /> : null}
        </>
      ))}
      {iWroteRoot && !root.deleted ? <Readers root={root} viewer={viewer} /> : null}
      {root.deleted && !iWroteRoot ? null : (
        <form method="post" action={`/t/${root.id}/reply`}>
          <label for="reply">Reply to everyone in this thread</label>
          <textarea id="reply" name="words" maxLength={MAX_WORDS} required></textarea>
          <div className="actions"><button className="primary" type="submit">Reply</button></div>
        </form>
      )}
    </Page>
  );
}

function OwnActions({ t }: { t: ThoughtView }) {
  return (
    <details className="card">
      <summary className="label">Edit or delete</summary>
      <form method="post" action={`/t/${t.id}/edit`}>
        <label for={`edit-${t.id}`}>New wording (the old one stays readable)</label>
        <textarea id={`edit-${t.id}`} name="words" maxLength={MAX_WORDS} required>{t.words ?? ""}</textarea>
        <div className="actions">
          <button type="submit">Save edit</button>
          <button className="danger" type="submit" formAction={`/t/${t.id}/delete`} formNoValidate>Delete</button>
        </div>
      </form>
    </details>
  );
}

function Readers({ root, viewer }: { root: ThoughtView; viewer: PersonId }) {
  const others = root.readers.filter((r) => r.id !== viewer);
  if (!others.length) return null;
  return (
    <details className="card">
      <summary className="label">Readers</summary>
      <ul className="plain">
        {others.map((r) => (
          <li>
            {r.name}
            <form method="post" action={`/t/${root.id}/remove-reader`} className="inline">
              <input type="hidden" name="person" value={r.id} />
              <button className="link" type="submit">Remove from this thread</button>
            </form>
          </li>
        ))}
      </ul>
    </details>
  );
}

function Missing() {
  return (
    <Page title="Not here" signedIn>
      <h1>That thought isn't here</h1>
      <p>It may have been deleted, or it wasn't shared with you.</p>
    </Page>
  );
}

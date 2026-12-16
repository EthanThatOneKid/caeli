// Lists: what's waiting for you, your own thoughts, search, and the trash.
import type { App } from "persei/app.ts";
import type { AppContext } from "../app/build.ts";
import type { AppState, Deps } from "../app/deps.ts";
import type { PersonId, ThoughtFilter, ThoughtView } from "../core/types.ts";
import { readVisible } from "../core/visible.ts";
import { requireViewer } from "./auth.tsx";
import { Page, page, when } from "./layout.tsx";
import { takeFlash } from "./people.tsx";
import { ThoughtCard, Words } from "./thought-card.tsx";

const PAGE_SIZE = 50;
const LIVE = ["/assets/live.js"];

export function mountThoughts(app: App<AppState>, deps: Deps): void {
  const list = (ctx: AppContext, filter: Omit<ThoughtFilter, "limit">) =>
    readVisible(deps.core.db, ctx.state.viewer as PersonId, deps.core.now(), { ...filter, limit: PAGE_SIZE });

  app.get("/", (ctx) => {
    if (!ctx.state.viewer) return ctx.redirect("/sign-in");
    const items = list(ctx, { waiting: true });
    return page(ctx, (
      <Page title="Waiting" current="/" signedIn scripts={LIVE}>
        <h1>Waiting for you</h1>
        <Notice text={takeFlash(ctx, "notice")} />
        <Search />
        {items.length === 0
          ? <p className="empty">Nothing's waiting. When someone shares with you, it shows up here.</p>
          : items.map((t) => <ThoughtCard t={t} threadLink doneButton now={deps.core.now()} />)}
      </Page>
    ));
  });

  app.get("/mine", (ctx) => {
    const gate = requireViewer(ctx);
    if (gate) return gate;
    const before = Number(ctx.query.get("before")) || undefined;
    const items = list(ctx, { authorId: ctx.state.viewer as PersonId, topOnly: true, before });
    return page(ctx, (
      <Page title="Mine" current="/mine" signedIn scripts={LIVE}>
        <h1>Your thoughts</h1>
        <Notice text={takeFlash(ctx, "notice")} />
        <p><a className="button primary" href="/write">Write</a> <a href="/trash">Trash</a></p>
        <Listing items={items} now={deps.core.now()} more="/mine" />
      </Page>
    ));
  });

  app.get("/search", (ctx) => {
    const gate = requireViewer(ctx);
    if (gate) return gate;
    const q = (ctx.query.get("q") ?? "").slice(0, 200);
    const items = q.trim() ? list(ctx, { text: q }) : [];
    return page(ctx, (
      <Page title="Search" signedIn>
        <h1>Search</h1>
        <Search q={q} />
        {q.trim() && items.length === 0 ? <p className="empty">Nothing you can read matches “{q}”.</p> : null}
        {items.map((t) => <ThoughtCard t={t} threadLink now={deps.core.now()} />)}
      </Page>
    ));
  });

  app.get("/trash", (ctx) => {
    const gate = requireViewer(ctx);
    if (gate) return gate;
    const items = list(ctx, { trash: true });
    return page(ctx, (
      <Page title="Trash" signedIn>
        <h1>Trash</h1>
        <p className="dusk">Deleted thoughts stay here for {Math.round(deps.core.trashMs / 86_400_000)} days, then they're gone for good. Readers see them as deleted meanwhile.</p>
        {items.length === 0 ? <p className="empty">The trash is empty.</p> : null}
        {items.map((t) => <TrashItem t={t} until={(t.trashedAt ?? 0) + deps.core.trashMs} />)}
      </Page>
    ));
  });
}

function Listing({ items, now, more }: { items: ThoughtView[]; now: number; more: string }) {
  if (items.length === 0) return <p className="empty">Nothing yet. Write something; it stays just yours until you share it.</p>;
  const last = items[items.length - 1];
  return (
    <>
      {items.map((t) => <ThoughtCard t={t} threadLink now={now} />)}
      {items.length === PAGE_SIZE && last ? <p><a href={`${more}?before=${last.createdAt}`}>Older</a></p> : null}
    </>
  );
}

function TrashItem({ t, until }: { t: ThoughtView; until: number }) {
  return (
    <article className="card">
      <Words words={t.words ?? ""} links={[]} />
      <div className="actions">
        <span className="label">Gone for good {when(until)}</span>
        <form method="post" action={`/t/${t.id}/restore`} className="inline">
          <button type="submit">Restore</button>
        </form>
        <form method="post" action={`/t/${t.id}/delete`} className="inline">
          <input type="hidden" name="forGood" value="1" />
          <button className="danger" type="submit">Delete for good</button>
        </form>
      </div>
    </article>
  );
}

function Search({ q = "" }: { q?: string }) {
  return (
    <form method="get" action="/search" role="search" className="actions">
      <input aria-label="Search what you can read" name="q" value={q} placeholder="Search" maxLength={200} />
    </form>
  );
}

export function Notice({ text }: { text: string | null }) {
  return text ? <p className="notice" role="status">{text}</p> : null;
}

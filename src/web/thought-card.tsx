// How a thought looks on a page.
import type { LinkView, ThoughtView } from "../core/types.ts";
import { when } from "./layout.tsx";
import { linkify, type Piece } from "./linkify.ts";

export interface CardProps {
  t: ThoughtView;
  /** Show a link to its thread. */
  threadLink?: boolean;
  /** Show the read-it button (things sent to the viewer). */
  doneButton?: boolean;
  now: number;
}

export function ThoughtCard({ t, threadLink, doneButton, now }: CardProps) {
  if (t.deleted) {
    return <article className="card deleted" id={`t-${t.id}`}>{t.author.name} deleted this.</article>;
  }
  const others = t.readers.filter((r) => r.name !== "You" && r.id !== t.author.id);
  const held = t.sendsAt !== null && t.sendsAt > now;
  return (
    <article className={t.replyTo ? "card reply" : "card"} id={`t-${t.id}`}>
      <div className="meta">
        {t.done === false ? <span className="unread" role="img" aria-label="Waiting for you" title="Waiting for you" /> : null}
        <strong>{t.author.name}</strong>
        <span>{when(t.createdAt)}</span>
        {t.edited ? <a href={`/t/${t.id}/versions`}>edited</a> : null}
        {t.typedBy === "assistant" ? <span className="chip">written by an assistant</span> : null}
      </div>
      <Words words={t.words ?? ""} links={t.links} large={!t.replyTo} />
      <div className="meta">
        {t.constellation ? <span className="chip">{t.constellation}</span> : null}
        <span>{others.length ? `For ${others.map((r) => r.name).join(", ")}` : "Only you"}</span>
        {held ? <span>Sends at {when(t.sendsAt as number)}. Delete before then and nobody sees it.</span> : null}
      </div>
      <div className="actions">
        {threadLink ? <a href={`/t/${t.rootId}#t-${t.id}`}>Open</a> : null}
        {doneButton && t.done === false
          ? (
            <form method="post" action={`/t/${t.id}/done`} className="inline">
              <button type="submit">I've read it</button>
            </form>
          )
          : null}
      </div>
    </article>
  );
}

/** Words with their links on the anchor text (or listed after), and bare addresses linked. */
export function Words({ words, links, large }: { words: string; links: LinkView[]; large?: boolean }) {
  const parts: Piece[] = [words];
  const loose: LinkView[] = [];
  for (const link of links) {
    if (!link.anchor) {
      loose.push(link);
      continue;
    }
    const i = parts.findIndex((p) => typeof p === "string" && p.includes(link.anchor as string));
    if (i < 0) {
      loose.push(link);
      continue;
    }
    const text = parts[i] as string;
    const at = text.indexOf(link.anchor);
    parts.splice(i, 1, text.slice(0, at), { text: link.anchor, url: link.url }, text.slice(at + link.anchor.length));
  }
  return (
    <>
      <p className={large ? "words lg" : "words"}>
        {parts.flatMap((p) => typeof p === "string" ? linkify(p) : [p]).map((p) =>
          typeof p === "string" ? p : <a href={p.url} rel="noopener noreferrer nofollow ugc">{p.text}</a>
        )}
      </p>
      {loose.length
        ? (
          <ul className="plain">
            {loose.map((l) => <li><a href={l.url} rel="noopener noreferrer nofollow">{l.url}</a></li>)}
          </ul>
        )
        : null}
    </>
  );
}

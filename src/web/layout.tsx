// The page shell every web page shares.
import { renderToString } from "persei/jsx.ts";
import type { ComponentChildren } from "preact";
import type { AppContext } from "../app/build.ts";

export interface PageProps {
  title: string;
  /** Path of the current section, to mark it in the nav. */
  current?: string;
  signedIn: boolean;
  /** Extra scripts (islands) to load. */
  scripts?: string[];
  children: ComponentChildren;
}

const NAV = [
  ["/", "Waiting"],
  ["/mine", "Mine"],
  ["/write", "Write"],
  ["/people", "People"],
  ["/connect", "Connect"],
] as const;

export function Page({ title, current, signedIn, scripts = [], children }: PageProps) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="color-scheme" content="light dark" />
        <title>{title === "Caeli" ? title : `${title} · Caeli`}</title>
        <link rel="icon" href="/assets/favicon.svg" type="image/svg+xml" />
        <link rel="stylesheet" href="/assets/app.css" />
      </head>
      <body>
        <header className="top">
          <a className="brand" href="/">
            <img src="/assets/favicon.svg" width={28} height={28} alt="" />
            Caeli
          </a>
          {signedIn
            ? (
              <nav aria-label="Main">
                {NAV.map(([href, label]) => (
                  <a href={href} aria-current={current === href ? "page" : undefined}>{label}</a>
                ))}
              </nav>
            )
            : null}
        </header>
        <main className="wrap">{children}</main>
        <footer>
          Caeli is in alpha. <a href="/docs">Docs</a> · <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a> ·{" "}
          <a href="https://github.com/EthanThatOneKid/caeli" rel="noopener noreferrer">GitHub</a>
          {signedIn
            ? (
              <>
                {" · "}
                <form className="inline" method="post" action="/sign-out">
                  <button className="link" type="submit">Sign out</button>
                </form>
              </>
            )
            : null}
        </footer>
        <script type="module" src="/assets/time.js"></script>
        {scripts.map((src) => <script type="module" src={src}></script>)}
      </body>
    </html>
  );
}

/** Renders a full page. */
export function page(ctx: AppContext, vnode: unknown, status = 200): Response {
  return ctx.html(`<!DOCTYPE html>${renderToString(vnode)}`, { status });
}

/** A time in UTC; assets/time.js shows it in the reader's own zone. */
export function when(ms: number): string {
  return new Date(ms).toISOString().slice(0, 16).replace("T", " ") + " UTC";
}

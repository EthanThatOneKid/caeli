// Links between the docs pages.

const PAGES = [["/docs", "Intro"], ["/docs/connectors", "Connectors"]];

/** Links between the docs pages. */
export function DocsNav({ current }: { current: string }) {
  return (
    <nav aria-label="Docs" className="actions">
      {PAGES.map(([href, label]) => <a href={href} aria-current={current === href ? "page" : undefined}>{label}</a>)}
    </nav>
  );
}

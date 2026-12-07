// Connect: how to add Caeli to Claude or ChatGPT, and the apps already connected.
import type { App } from "persei";
import type { AppState, Deps } from "../app/deps.ts";
import { mcpResource } from "../config.ts";
import type { PersonId } from "../core/types.ts";
import { type Connection, connectionsOf, revokeOwnGrant } from "../oauth/store.ts";
import { requireViewer } from "./auth.tsx";
import { Page, page, when } from "./layout.tsx";
import { field, readForm } from "./people.tsx";

export function mountConnect(app: App<AppState>, deps: Deps): void {
  app.get("/connect", (ctx) => {
    const gate = requireViewer(ctx);
    if (gate) return gate;
    const connections = connectionsOf(deps.core.db, ctx.state.viewer as PersonId);
    return page(ctx, <ConnectPage url={mcpResource(deps.config)} connections={connections} />);
  });

  app.post("/connect/disconnect", async (ctx) => {
    const gate = requireViewer(ctx);
    if (gate) return gate;
    revokeOwnGrant(deps.core.db, deps.core.now, ctx.state.viewer as PersonId, field(await readForm(ctx), "grant"));
    return ctx.redirect("/connect");
  });
}

function ConnectPage({ url, connections }: { url: string; connections: Connection[] }) {
  return (
    <Page title="Connect" current="/connect" signedIn>
      <h1>Use Caeli from your AI assistant</h1>
      <p>Add this address as a custom connector:</p>
      <p className="notice"><code className="token">{url}</code></p>
      <h2>Claude</h2>
      <p>Settings → Connectors → Add custom connector. Paste the address, then sign in to Caeli and allow it.</p>
      <h2>ChatGPT</h2>
      <p>
        Custom connectors need developer mode, which not every ChatGPT plan has, and its menu has moved over time.
        Where you can add a custom MCP connector, paste the address and choose OAuth.
      </p>
      <p className="dusk">
        Your assistant saves your words as you said them and marks anything it wrote itself. Before sharing, it shows
        you who would read it and waits for your yes.
      </p>
      <h2>Connected apps</h2>
      {connections.length === 0
        ? <p className="empty">Nothing connected yet.</p>
        : (
          <ul className="plain">
            {connections.map((c) => (
              <li>
                <strong>{c.name}</strong>
                <span className="label">connected {when(c.createdAt)}{c.lastUsedAt ? `, last used ${when(c.lastUsedAt)}` : ""}</span>
                <form method="post" action="/connect/disconnect" className="inline">
                  <input type="hidden" name="grant" value={c.grantId} />
                  <button className="danger" type="submit">Disconnect</button>
                </form>
              </li>
            ))}
          </ul>
        )}
    </Page>
  );
}

// /docs/connectors: adding Caeli to an AI assistant.
import { DocsNav } from "./docs-nav.tsx";
import { Page } from "./layout.tsx";

export function DocsConnectors({ signedIn, url }: { signedIn: boolean; url: string }) {
  return (
    <Page title="Connectors" signedIn={signedIn}>
      <DocsNav current="/docs/connectors" />
      <h1>Connect an assistant</h1>
      <p>Caeli's connector address:</p>
      <p className="notice"><code className="token">{url}</code></p>
      <p>Each assistant then sends you to Caeli to sign in and allow it. You can disconnect it any time on the Connect page.</p>
      <h2>Claude</h2>
      <p>Settings → Connectors → Add custom connector. Paste the address, then sign in to Caeli and allow it.</p>
      <h2>Claude Code</h2>
      <pre><code>claude mcp add --transport http caeli {url}</code></pre>
      <p>Then run <code>/mcp</code> in Claude Code, pick caeli, and choose Authenticate.</p>
      <h2>Codex</h2>
      <pre><code>codex mcp add caeli --url {url}{"\n"}codex mcp login caeli</code></pre>
      <h2>ChatGPT</h2>
      <p>
        Custom connectors need developer mode, which not every ChatGPT plan has, and its menu has moved over time.
        Where you can add a custom MCP connector, paste the address and choose OAuth.
      </p>
      <h2>Other MCP clients</h2>
      <p>
        Streamable HTTP with OAuth: PKCE, dynamic client registration or a client ID metadata document. Scopes are{" "}
        <code>thoughts.read</code> and <code>thoughts.write</code>. Discovery starts at{" "}
        <code>/.well-known/oauth-protected-resource/mcp</code>.
      </p>
      <h2>What it can do</h2>
      <p>
        Read what's waiting for you, search and read threads, save, reply, edit, mark read, delete and restore. Sharing,
        and saving words the assistant wrote itself, always shows a preview first and needs your yes.
      </p>
    </Page>
  );
}

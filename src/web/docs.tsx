// /docs: public pages on how Caeli works and how to connect an assistant.
import type { App } from "persei/app.ts";
import type { AppState, Deps } from "../app/deps.ts";
import { mcpResource } from "../config.ts";
import { DocsConnectors } from "./docs-connectors.tsx";
import { DocsIntro } from "./docs-intro.tsx";
import { page } from "./layout.tsx";

export function mountDocs(app: App<AppState>, deps: Deps): void {
  app.get("/docs", (ctx) => page(ctx, <DocsIntro signedIn={ctx.state.viewer !== null} />));
  app.get("/docs/connectors", (ctx) =>
    page(ctx, <DocsConnectors signedIn={ctx.state.viewer !== null} url={mcpResource(deps.config)} />));
}

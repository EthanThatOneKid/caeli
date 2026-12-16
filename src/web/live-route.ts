// The live socket: tells a signed-in page that something changed, by id only.
import type { App } from "persei/app.ts";
import type { AppState, Deps } from "../app/deps.ts";

export function mountLive(app: App<AppState>, deps: Deps): void {
  app.get("/live", (ctx) => {
    const viewer = ctx.state.viewer;
    if (!viewer) return ctx.status(401).text("Sign in first.");
    if (ctx.req.headers.get("upgrade")?.toLowerCase() !== "websocket") return ctx.status(426).text("WebSocket only.");
    // Browsers send Origin on every WebSocket. Another site, even one on a
    // sibling etok.me subdomain that the Lax cookie reaches, may not listen in.
    const origin = ctx.req.headers.get("origin");
    if (origin !== null && origin !== deps.config.origin) return ctx.status(403).text("Wrong origin.");
    return deps.live.open(viewer, ctx.req);
  });
}

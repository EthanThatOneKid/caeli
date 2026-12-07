// The live socket: tells a signed-in page that something changed, by id only.
import { upgradeWebSocket } from "andromeda:http";
import type { App } from "persei";
import type { AppState, Deps } from "../app/deps.ts";

export function mountLive(app: App<AppState>, deps: Deps): void {
  app.get("/live", (ctx) => {
    const viewer = ctx.state.viewer;
    if (!viewer) return ctx.status(401).text("Sign in first.");
    if (ctx.req.headers.get("upgrade")?.toLowerCase() !== "websocket") return ctx.status(426).text("WebSocket only.");
    const { socket, response } = upgradeWebSocket(ctx.req);
    let remove = () => {};
    socket.onopen = () => {
      remove = deps.live.add(viewer, socket);
    };
    socket.onclose = () => remove();
    socket.onerror = () => remove();
    return response;
  });
}

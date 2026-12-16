// Stands in for Andromeda's andromeda:http module, which Persei's App imports
// for App.listen(). On Workers the runtime calls our fetch handler instead, so
// neither function is ever reached; they fail loudly if something changes that.

export interface ServeOptions {
  port?: number;
  hostname?: string;
}

export function serve(): Promise<void> {
  throw new Error("andromeda:http serve() isn't available on Workers; use App.fetch().");
}

export function upgradeWebSocket(): never {
  throw new Error("andromeda:http upgradeWebSocket() isn't available on Workers.");
}

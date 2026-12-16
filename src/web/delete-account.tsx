// Deleting your own account: a page that says exactly what happens, then the button.
import type { App } from "persei/app.ts";
import type { AppState, Deps } from "../app/deps.ts";
import { deleteAccount } from "../core/delete-account.ts";
import type { PersonId } from "../core/types.ts";
import { requireViewer } from "./auth.tsx";
import { Page, page } from "./layout.tsx";
import { readForm } from "./people.tsx";

export function mountDeleteAccount(app: App<AppState>, deps: Deps): void {
  app.get("/people/delete", (ctx) => requireViewer(ctx) ?? page(ctx, <ConfirmPage />));

  app.post("/people/delete", async (ctx) => {
    const gate = requireViewer(ctx);
    if (gate) return gate;
    if ((await readForm(ctx)).get("confirm") !== "delete") return ctx.redirect("/people/delete");
    deleteAccount(deps.core, ctx.state.viewer as PersonId);
    await ctx.state.session.destroy();
    return page(ctx, <GonePage />);
  });
}

function ConfirmPage() {
  return (
    <Page title="Delete your account" current="/people" signedIn>
      <h1>Delete your account?</h1>
      <p>This can't be undone. Right away:</p>
      <ul>
        <li>Everything you wrote is deleted for good. People you shared with see that it was deleted.</li>
        <li>You stop seeing anything others shared with you.</li>
        <li>Your contacts, constellations, unused invites and connected apps are removed.</li>
        <li>Signing in again starts a new, empty account, which needs a new invite.</li>
      </ul>
      <p className="dusk">Copies can stay in the database's recovery history for up to 30 days.</p>
      <form method="post" action="/people/delete" className="actions">
        <input type="hidden" name="confirm" value="delete" />
        <button className="danger" type="submit">Delete my account</button>
        <a href="/people">Keep my account</a>
      </form>
    </Page>
  );
}

function GonePage() {
  return (
    <Page title="Account deleted" signedIn={false}>
      <h1>Your account is deleted.</h1>
      <p>Everything you wrote is gone. Thanks for trying Caeli.</p>
    </Page>
  );
}

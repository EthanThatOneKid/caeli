// Sign in with GitHub, sign out, and invite links.
import type { App } from "persei/app.ts";
import type { AppState, Deps } from "../app/deps.ts";
import type { AppContext } from "../app/build.ts";
import { authorizeUrl, profileFromCode } from "../auth/github.ts";
import { acceptInvite, findInvite, signInWithGithub } from "../core/accounts.ts";
import { newToken } from "../core/ids.ts";
import { CaeliError } from "../core/types.ts";
import { Page, page } from "./layout.tsx";

/** Invite tokens are base64url, 43 characters. */
const TOKEN = /^[A-Za-z0-9_-]{20,64}$/;

export function mountAuth(app: App<AppState>, deps: Deps): void {
  app.get("/sign-in", (ctx) => {
    if (ctx.state.viewer) return ctx.redirect("/");
    return page(ctx, <SignIn message={ctx.query.get("m")} />);
  });

  app.get("/auth/github", (ctx) => {
    const state = newToken();
    ctx.state.session.set("oauthState", state);
    return ctx.redirect(authorizeUrl(deps.github, state));
  });

  app.get("/auth/github/callback", async (ctx) => {
    const expected = ctx.state.session.get("oauthState");
    ctx.state.session.delete("oauthState");
    const code = ctx.query.get("code");
    if (!code || typeof expected !== "string" || ctx.query.get("state") !== expected) {
      return ctx.redirect("/sign-in?m=expired");
    }
    const invite = ctx.state.session.get("invite");
    try {
      const profile = await profileFromCode(deps.github, code, deps.fetcher);
      const result = await signInWithGithub(
        deps.core.db, deps.core.now, profile, { ownerLogin: deps.config.ownerGithubLogin },
        typeof invite === "string" ? invite : null,
      );
      await ctx.state.session.regenerate();
      // Only its hash is kept anywhere else; the link has done its job.
      ctx.state.session.delete("invite");
      ctx.state.session.set("personId", result.personId);
      const returnTo = ctx.state.session.get("returnTo");
      ctx.state.session.delete("returnTo");
      if (typeof returnTo === "string" && returnTo.startsWith("/oauth/authorize?")) return ctx.redirect(returnTo);
      return ctx.redirect(result.created ? "/people?welcome=1" : "/");
    } catch (error) {
      if (error instanceof CaeliError) {
        ctx.state.session.delete("invite");
        return page(ctx, <SignIn message="invite" />, 403);
      }
      console.error("GitHub sign-in failed:", (error as Error).message);
      return ctx.redirect("/sign-in?m=github");
    }
  });

  app.post("/sign-out", async (ctx) => {
    await ctx.state.session.destroy();
    return ctx.redirect("/sign-in");
  });

  app.get("/invite/:token", async (ctx) => {
    const token = ctx.params.token ?? "";
    const invite = TOKEN.test(token) ? await findInvite(deps.core.db, deps.core.now, token) : null;
    if (!invite) return page(ctx, <InviteGone signedIn={ctx.state.viewer !== null} />, 404);
    if (!ctx.state.viewer) ctx.state.session.set("invite", token);
    return page(ctx, <InvitePage from={invite.fromName} token={token} signedIn={ctx.state.viewer !== null} />);
  });

  app.post("/invite/:token", async (ctx) => {
    const viewer = ctx.state.viewer;
    if (!viewer) return ctx.redirect("/sign-in");
    try {
      await acceptInvite(deps.core.db, deps.core.now, ctx.params.token ?? "", viewer);
      return ctx.redirect("/people?connected=1");
    } catch (error) {
      if (error instanceof CaeliError) return page(ctx, <InviteGone signedIn message={error.message} />, 400);
      throw error;
    }
  });
}

const MESSAGES: Record<string, string> = {
  expired: "That sign-in took too long or came from another tab. Try again.",
  github: "GitHub didn't let us in just now. Try again in a moment.",
  invite: "Caeli is invite-only for now. Ask someone on Caeli for an invite link, then open it here.",
};

function SignIn({ message }: { message: string | null }) {
  const text = message ? MESSAGES[message] : undefined;
  return (
    <Page title="Sign in" signedIn={false}>
      <h1>Your words, for the people you pick.</h1>
      <p className="dusk">
        Caeli keeps what you write exactly as you wrote it, and shares it only with the people you choose. Your AI
        assistant can save and read for you, too.
      </p>
      {text ? <p className="notice" role="status">{text}</p> : null}
      <p>
        <a className="button primary" href="/auth/github">Sign in with GitHub</a>
      </p>
      <p className="dusk">
        <small>Caeli only reads your GitHub name and username. It never posts or reads your code.</small>
      </p>
    </Page>
  );
}

function InvitePage({ from, token, signedIn }: { from: string; token: string; signedIn: boolean }) {
  return (
    <Page title="You're invited" signedIn={signedIn}>
      <h1>{from} invited you to Caeli</h1>
      <p className="dusk">Accept and you'll be contacts: either of you can share thoughts with the other.</p>
      {signedIn
        ? (
          <form method="post" action={`/invite/${token}`}>
            <button className="primary" type="submit">Accept</button>
          </form>
        )
        : <p><a className="button primary" href="/auth/github">Sign in with GitHub to accept</a></p>}
    </Page>
  );
}

function InviteGone({ signedIn, message }: { signedIn: boolean; message?: string }) {
  return (
    <Page title="Invite" signedIn={signedIn}>
      <h1>That invite doesn't work</h1>
      <p>{message ?? "It's been used or has expired. Ask for a new one."}</p>
    </Page>
  );
}

/** Sends people who aren't signed in to the sign-in page. */
export function requireViewer(ctx: AppContext): Response | null {
  return ctx.state.viewer ? null : ctx.redirect("/sign-in");
}

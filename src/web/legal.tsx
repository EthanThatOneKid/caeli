// Privacy note and terms. Alpha drafts: plain words, no legal review yet.
import type { App } from "persei/app.ts";
import type { AppState, Deps } from "../app/deps.ts";
import { Page, page } from "./layout.tsx";

const CONTACT = "ethan.r.davidson@gmail.com";
const UPDATED = "December 15, 2026";

export function mountLegal(app: App<AppState>, _deps: Deps): void {
  app.get("/privacy", (ctx) => page(ctx, <Privacy signedIn={ctx.state.viewer !== null} />));
  app.get("/terms", (ctx) => page(ctx, <Terms signedIn={ctx.state.viewer !== null} />));
}

function Draft() {
  return <p className="notice">Alpha draft, last changed {UPDATED}. It will change before Caeli leaves alpha.</p>;
}

function Privacy({ signedIn }: { signedIn: boolean }) {
  return (
    <Page title="Privacy" signedIn={signedIn}>
      <h1>Privacy</h1>
      <Draft />
      <h2>What Caeli keeps</h2>
      <ul>
        <li>From GitHub: your account number, username and display name. Never your GitHub token, code or email.</li>
        <li>What you write, every wording of it, the links in it, and who you shared it with.</li>
        <li>Your contacts, the names you use for them, and your constellations.</li>
        <li>Invites, sign-in sessions and connected apps. Invite links and app tokens are kept only as one-way hashes.</li>
        <li>
          Basic request logs (method, path, status, time) for keeping the service running, deleted after 7 days.
          Cloudflare, which runs Caeli, also sees your IP address, as any host would.
        </li>
      </ul>
      <h2>Who sees it</h2>
      <p>
        Only you, and the people you pick for each thought. Removing someone from a thread stops them seeing it from
        then on. Caeli shows no ads, sells nothing about you, and doesn't train AI on what you write.
      </p>
      <h2>Connected assistants</h2>
      <p>
        If you connect an assistant like Claude or ChatGPT, it can read and write as you, within what you allowed.
        What it reads goes to that company and follows their privacy terms. You can disconnect it any time on the
        Connect page.
      </p>
      <h2>Deleting</h2>
      <p>
        Deleted thoughts sit in your trash for 30 days, then are deleted for good. Copies can stay in the
        database's recovery history for up to 30 more days. To delete your whole account, use "Delete my account" on
        the People page: everything you wrote is deleted for good at once. Questions:{" "}
        <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.
      </p>
      <h2>Where it lives</h2>
      <p>
        Caeli runs on Cloudflare. Its database runs in a Cloudflare data center Caeli asks to be in western North
        America, with copies in nearby Cloudflare data centers and Cloudflare's storage. Sign-in goes through GitHub.
      </p>
      <h2>Age</h2>
      <p>Caeli is for people 13 and older.</p>
      <h2>Questions</h2>
      <p>Email <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.</p>
    </Page>
  );
}

function Terms({ signedIn }: { signedIn: boolean }) {
  return (
    <Page title="Terms" signedIn={signedIn}>
      <h1>Terms</h1>
      <Draft />
      <h2>It's an alpha</h2>
      <p>
        Caeli is early. It can break, change, or lose data, and it may shut down. Keep your own copy of anything you
        can't lose. It's provided as is, without warranties, as far as the law allows.
      </p>
      <h2>Your words are yours</h2>
      <p>
        You keep the rights to what you write. You let Caeli store it and show it to the people you pick, and nothing
        more.
      </p>
      <h2>Be decent</h2>
      <p>
        Don't use Caeli to harass anyone, to share what isn't yours to share, to break the law, or to attack the
        service. Accounts that do can be suspended.
      </p>
      <h2>Who can join</h2>
      <p>You need to be 13 or older, and during alpha you need an invite.</p>
      <h2>Questions</h2>
      <p>Email <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.</p>
    </Page>
  );
}

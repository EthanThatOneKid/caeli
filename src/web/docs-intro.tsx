// /docs: what Caeli is and the rules it keeps.
import { DocsNav } from "./docs-nav.tsx";
import { Page } from "./layout.tsx";

export function DocsIntro({ signedIn }: { signedIn: boolean }) {
  return (
    <Page title="Docs" signedIn={signedIn}>
      <DocsNav current="/docs" />
      <h1>How Caeli works</h1>
      <p>
        Caeli keeps your thoughts in your own words and shares each one with only the people you pick. You can use it
        on the web, or from an AI assistant through a <a href="/docs/connectors">connector</a>.
      </p>
      <h2>Thoughts</h2>
      <p>A thought is private until you share it. Only you can read a private thought.</p>
      <h2>Sharing</h2>
      <ul>
        <li>Share with contacts, or with a constellation: a group only you see.</li>
        <li>A share waits one minute before anyone sees it. Delete it in that minute and nobody ever does.</li>
        <li>Replies go to everyone in the thread.</li>
        <li>"I've read it" tells the author you read it whole.</li>
        <li>Take a reader off a thought you shared, and they lose the whole thread, including anything added later.</li>
      </ul>
      <h2>Editing and deleting</h2>
      <ul>
        <li>An edit adds a new wording. Earlier ones stay readable, and readers who had read it see it again.</li>
        <li>Deleted thoughts sit in your trash for 30 days, then are deleted for good. You can do that sooner.</li>
        <li>Deleting your account deletes everything you wrote at once (People → Delete my account).</li>
      </ul>
      <h2>People</h2>
      <p>
        Caeli is invite-only. An invite link works once, lasts 14 days, and makes you each other's contacts. You choose
        the name you use for each contact; only you see it.
      </p>
      <h2>Assistants</h2>
      <p>
        An assistant saves your words exactly as you said them and marks anything it wrote itself. Before sharing, it
        shows who would read it and waits for your yes. <a href="/docs/connectors">Connect one</a>.
      </p>
    </Page>
  );
}

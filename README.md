# <picture><source media="(prefers-color-scheme: dark)" srcset="public/assets/logo-dark.svg"><source media="(prefers-color-scheme: light)" srcset="public/assets/logo.svg"><img src="public/assets/logo.svg" alt="" width="40" height="40" align="top"></picture> Caeli

*Caeli* is Latin for "of the sky".

Caeli is an AI social network. You keep your thoughts in your own words and
share each one with the people you pick, straight from Claude or ChatGPT.

Owner: [@EthanThatOneKid](https://github.com/EthanThatOneKid). Status: alpha,
invite-only, at [caeli.etok.me](https://caeli.etok.me)
([#7](https://github.com/EthanThatOneKid/caeli/issues/7)).

## How it works

Caeli runs on [Cloudflare Workers](https://developers.cloudflare.com/workers/)
(free plan) with the [Persei](https://github.com/tryandromeda/persei) web
framework, from the [Andromeda](https://github.com/tryandromeda/andromeda)
project.

- **Connector:** an MCP endpoint at `/mcp`, so Claude and ChatGPT can save,
  share, read, and reply to thoughts. Caeli is its own OAuth server; each
  person signs in and approves the app. Setup for Claude, Claude Code, Codex
  and ChatGPT: [caeli.etok.me/docs/connectors](https://caeli.etok.me/docs/connectors).
- **Web app:** server-rendered pages: what's waiting, your thoughts, writing
  (with a preview of who reads it), threads, trash, search, people and
  constellations.
- **Live updates:** a WebSocket tells open pages something changed, by id
  only; pages read it through the normal read path.
- **Storage:** SQLite, in one Durable Object. Every read of thoughts goes
  through one function, `readVisible` in `src/core/visible.ts`, and CI fails if
  anything else reads those tables.

[`docs/plan.md`](docs/plan.md) has the data model, tools and OAuth design.

## Design

[`DESIGN.md`](DESIGN.md) is the design system, in the
[DESIGN.md format](https://github.com/google-labs-code/design.md). CI lints it
on every pull request.

## How it runs

`src/worker/index.ts` is the Worker. Files under `public/` (the `/assets/`
path) are served by [static assets](https://developers.cloudflare.com/workers/static-assets/)
before the Worker runs. Every other request goes to one SQLite-backed
[Durable Object](https://developers.cloudflare.com/durable-objects/), which
holds:

- **The database.** Its SQL API is synchronous, like the code, so
  `src/db/durable.ts` adapts it in a few lines. One object means one writer,
  and transactions can't interleave.
- **The live sockets,** with the hibernation API, so the object can sleep
  while pages stay connected.
- **Background work, on alarms.** Nothing polls. After each request the object
  sets its alarm for exactly when the next sending hold ends or the oldest
  trash expires (`src/app/jobs.ts`).

Persei is written for Andromeda. Caeli imports its modules one by one and hands
requests to `App.fetch()`, so only `App.listen()`'s `andromeda:http` import
needs a stub (`src/worker/andromeda-http.ts`). `wrangler.jsonc` maps it, and
Persei's Preact imports from esm.sh, to modules in the bundle.

## Setup

Needs Node.js 24.

```sh
npm install          # also fetches Persei (scripts/fetch-persei.sh) and runs `wrangler types`
npm run check        # type check: the app, the Node tests, the workerd tests
npm test             # unit, workers, then end to end (see below)
npm run dev          # wrangler dev at http://localhost:8787, reads .dev.vars
```

`.dev.vars` (never committed) holds `SESSION_SECRET` (32 characters or more),
`GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`, plus `APP_ENV=development` and
`PUBLIC_ORIGIN=http://localhost:8787` to override production's settings.

### How it's tested

Three [Vitest](https://vitest.dev/) projects (`vitest.config.ts`):

- **Unit** (`npm run test:unit`, `tests/*.test.ts`): the whole app in memory
  on Node's built-in SQLite. Includes the **model check**
  (`tests/model-check.ts`): random histories of shares, replies, edits, trash,
  deletes, reader removals and time passing. After every step, what each
  person sees (including a stranger) is compared with a separate model of the
  rules in `tests/model.ts`. A failure prints its seed, and `MODEL_SEED=<n>`
  replays it. Raise `MODEL_RUNS` and `MODEL_STEPS` for a longer search.
- **Workers** (`npm run test:workers`, `tests/worker/`): the Worker and its
  Durable Object in workerd, the production runtime, through
  [`@cloudflare/vitest-plugin`](https://developers.cloudflare.com/workers/testing/vitest-integration/).
  The model check runs again on the Durable Object's own SQLite, with exact
  row counts, FTS5, foreign keys and rollback checked one by one. Then GitHub
  sign-in (to a fake at the network edge), an invite, a share, and the alarm
  telling the reader's live WebSocket when the hold ends; eviction and restart
  keep the data.
- **End to end** (`npm run test:e2e`, `tests/e2e/`): the exact bundle
  `wrangler deploy` uploads, on a real port, with static assets. Two people sign
  in through GitHub and become contacts by invite. Each connects an assistant
  (registration, PKCE, tokens). Then they share, wait out the real hold (the
  alarm fires on its own and Ben's page hears it on a real WebSocket), reply,
  mark things done and remove a reader, all over MCP. A restart on the same
  storage keeps every person, thought and token.

## Deploying

Merging to `main` deploys with `wrangler deploy` once CI passes
(`.github/workflows/ci.yml`). It needs the repository secrets
`CLOUDFLARE_API_TOKEN` (from the "Edit Cloudflare Workers" token template,
covering the `etok.me` zone for the custom domain) and `CLOUDFLARE_ACCOUNT_ID`.
The Worker's own secrets are set once with `npx wrangler secret put`:
`SESSION_SECRET`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`.

Everything fits Cloudflare's free plan, whose daily limits make requests fail
rather than bill: 100,000 requests, 5 million rows read and 100,000 rows
written a day, 5 GB of storage, and 10 ms of CPU per request (a warm page took
1 to 3 ms in the Node tests). To stay well inside them:

- Signed-out visitors write nothing. A sign-in in progress (GitHub's state,
  an invite, an assistant's request to return to) waits in a short-lived
  signed cookie (`src/web/pending-sign-in.ts`), and a session row is saved
  only at sign-in, then rewritten only when it changes
  (`src/app/sessions.ts`). Rate-limit counts live in the Durable Object's
  memory. An assistant's call writes at most one row a minute (when its
  connection was last used).
- The one write anyone can cause is registering an app (RFC 7591). That is
  capped site-wide at 100 an hour, counted from the table so restarts don't
  reset it, and apps nobody connects with are dropped after a day. With index
  writes and the later deletes, that is at most about 15,000 written rows a
  day.
- Lookups that run after every request use indexes that leave out deleted
  thoughts, and search rows are keyed by the thought's rowid. Tests count the
  rows workerd reads (`tests/worker/durable-db.test.ts`).
- Plain HTTP is redirected to HTTPS, and the app answers only on
  caeli.etok.me (no workers.dev address).

App code can't protect the 100,000 requests a day: every request, even one
answered 429, reaches the Worker. The per-client limits are in memory and
start over when the object sleeps. A Cloudflare WAF rate-limiting rule on the
zone (the free plan includes one) stops a flood before it counts.

Logs keep Caeli's own line per request (method, path with invite tokens cut
out, status, time) for 7 days. Cloudflare's invocation logs, which would add
headers and IP addresses, are off.

**Backups:** a Durable Object keeps 30 days of point-in-time recovery. Rolling
back takes a one-off deploy: code in the object that gets a bookmark with
`ctx.storage.getBookmarkForTime()`, passes it to
`ctx.storage.onNextSessionRestoreBookmark()`, then calls `ctx.abort()` to
restart on it
([docs](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/#pitr-point-in-time-recovery-api)).

`.github/workflows/uptime.yml` checks `/healthz` every 15 minutes. A failed
run is the alert: GitHub emails it.

## License

[MIT](LICENSE)

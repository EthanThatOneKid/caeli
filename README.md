# <picture><source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.svg"><source media="(prefers-color-scheme: light)" srcset="assets/logo.svg"><img src="assets/logo.svg" alt="" width="40" height="40" align="top"></picture> Caeli

*Caeli* is Latin for "of the sky".

Caeli is an AI social network. You keep your thoughts in your own words and
share each one with the people you pick, straight from Claude or ChatGPT.

Owner: [@EthanThatOneKid](https://github.com/EthanThatOneKid). Status: alpha,
invite-only, at [caeli.etok.me](https://caeli.etok.me)
([#7](https://github.com/EthanThatOneKid/caeli/issues/7)).

## How it works

Caeli runs on [Andromeda](https://github.com/tryandromeda/andromeda) with the
[Persei](https://github.com/tryandromeda/persei) web framework.

- **Connector:** an MCP endpoint at `/mcp`, so Claude and ChatGPT can save,
  share, read, and reply to thoughts. Caeli is its own OAuth server; each
  person signs in and approves the app. Setup for Claude, Claude Code, Codex
  and ChatGPT: [caeli.etok.me/docs/connectors](https://caeli.etok.me/docs/connectors).
- **Web app:** server-rendered pages: what's waiting, your thoughts, writing
  (with a preview of who reads it), threads, trash, search, people and
  constellations.
- **Live updates:** a WebSocket tells open pages something changed, by id
  only; pages read it through the normal read path.
- **Storage:** SQLite. Every read of thoughts goes through one function,
  `readVisible` in `src/core/visible.ts`, and CI fails if anything else reads
  those tables.

[`docs/plan.md`](docs/plan.md) has the data model, tools and OAuth design.

## Design

[`DESIGN.md`](DESIGN.md) is the design system, in the
[DESIGN.md format](https://github.com/google-labs-code/design.md). CI lints it
on every pull request.

## Setup

Needs [Andromeda](https://github.com/tryandromeda/andromeda) 0.2.2 on your
`PATH` and Node.js for type checks.

```sh
npm install && npm run persei   # dev tooling, and Persei's sources for types
npm run check                   # type check
npm test                        # tests, under Andromeda
npm run test:wsl                # the same, under Linux Andromeda in WSL (see below)
npm run test:e2e                # the end-to-end journey on real ports (test:e2e:wsl on Windows)
npm run dev                     # http://localhost:8080, reads .env.local
```

On Windows, Andromeda doesn't parse JSX in imported `.tsx` files
([andromeda#237](https://github.com/tryandromeda/andromeda/issues/237)), so
the web tests fail there; `npm run test:wsl` runs them in WSL instead.

### How it's tested

Everything runs on Andromeda, with no test framework.

- **Model check** (`tests/model.test.ts`): random histories of shares,
  replies, edits, trash, deletes, reader removals and time passing. After
  every step, what each person sees (including a stranger) is compared with a
  separate model of the rules in `tests/model.ts`. A failure prints its seed,
  and `MODEL_SEED=<n>` replays it. Raise `MODEL_RUNS` and `MODEL_STEPS` for a
  longer search.
- **Unit and web tests**: the rest of `tests/`, driving the whole app in
  memory.
- **End to end** (`tests/e2e/`): Caeli, built as `server.tsx` builds it with
  its own SQLite file and background jobs, plus a fake GitHub, both on real
  ports. Two people sign in through GitHub and become contacts by invite. Each
  connects an assistant (registration, PKCE, tokens). Then they share, wait out
  the real hold, reply, mark things done and remove a reader, all over MCP. A
  second server opened on the same database keeps every person, thought and
  token.

Andromeda's `fetch` and `WebSocket` act like a browser's: they won't send
`Cookie`, `Origin` or `Referer` headers
([andromeda#238](https://github.com/tryandromeda/andromeda/issues/238)). So the person's own browser steps in
the end-to-end test (sign-in pages, invite, consent, removing a reader) go
through the in-memory browser. Everything an assistant or GitHub does goes
over the network.

Merging to `main` deploys to Fly.io (`fly.toml`, `Dockerfile`) once CI
passes. The database lives on the `caeli_data` volume, snapshotted daily and
kept 14 days.

`sh scripts/restore-check.sh` proves a backup restores. It snapshots the live
volume, restores the copy into a temporary volume, checks the database there
(integrity, schema version, row counts) and removes the copy. It needs
`flyctl` and `jq`, and costs a few cents.

`.github/workflows/uptime.yml` checks `/healthz` every 15 minutes. A failed
run is the alert: GitHub emails it.

`.env.local` (never committed) holds `GITHUB_CLIENT_ID`,
`GITHUB_CLIENT_SECRET`, and `SESSION_SECRET`.

## License

[MIT](LICENSE)

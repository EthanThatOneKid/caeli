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
  person signs in and approves the app.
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

Needs [Andromeda](https://github.com/tryandromeda/andromeda) 0.2.0 on your
`PATH` and Node.js for type checks.

```sh
npm install && npm run persei   # dev tooling, and Persei's sources for types
npm run check                   # type check
npm test                        # tests, under Andromeda
npm run test:wsl                # the same, under Linux Andromeda in WSL (see below)
npm run dev                     # http://localhost:8080, reads .env.local
```

On Windows, Andromeda 0.2.0 doesn't parse JSX in imported `.tsx` files, so
the web tests fail there; `npm run test:wsl` runs them in WSL instead.

Merging to `main` deploys to Fly.io (`fly.toml`, `Dockerfile`) once CI
passes. The database lives on the `caeli_data` volume, snapshotted daily and
kept 14 days.

`.env.local` (never committed) holds `GITHUB_CLIENT_ID`,
`GITHUB_CLIENT_SECRET`, and `SESSION_SECRET`.

## License

[MIT](LICENSE)

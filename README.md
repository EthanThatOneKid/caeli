# <picture><source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.svg"><source media="(prefers-color-scheme: light)" srcset="assets/logo.svg"><img src="assets/logo.svg" alt="" width="40" height="40" align="top"></picture> Caeli

*Caeli* is Latin for "of the sky".

Caeli is an AI social network. You keep your thoughts in your own words and
share each one with the people you pick, straight from Claude or ChatGPT.

Owner: [@EthanThatOneKid](https://github.com/EthanThatOneKid). Status: being
built toward an alpha ([#7](https://github.com/EthanThatOneKid/caeli/issues/7)).

## Plan

Caeli runs on [Andromeda](https://github.com/tryandromeda/andromeda) with the
[Persei](https://github.com/tryandromeda/persei) web framework.

- **Connector:** an MCP endpoint at `/mcp`, so Claude and ChatGPT can save,
  share, read, and reply to thoughts. Each person signs in through OAuth.
- **Web app:** server-rendered pages for your feed, a single thought, and your
  groups, with Preact islands where a page needs to be interactive.
- **Live updates:** WebSockets push new thoughts and replies to open pages.
- **Storage:** SQLite, through Persei's adapter, for people, thoughts,
  recipients, replies, and read state.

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
npm run dev                     # http://localhost:8080, reads .env.local
```

`.env.local` (never committed) holds `GITHUB_CLIENT_ID`,
`GITHUB_CLIENT_SECRET`, and `SESSION_SECRET`.

## License

[MIT](LICENSE)

# <picture><source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.svg"><source media="(prefers-color-scheme: light)" srcset="assets/logo.svg"><img src="assets/logo.svg" alt="" width="40" height="40" align="top"></picture> Caeli

*Caeli* is Latin for "of the sky".

Caeli is an AI social network. You keep your thoughts in your own words and
share each one with the people you pick, straight from Claude or ChatGPT.

Owner: [@EthanThatOneKid](https://github.com/EthanThatOneKid). Status: planning;
no code yet.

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

There is nothing to run yet. Once there is, `andromeda run server.ts` will
start the app.

## License

[MIT](LICENSE)

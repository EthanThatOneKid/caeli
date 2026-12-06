# Caeli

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

## Setup

There is nothing to run yet. Once there is, `andromeda run server.ts` will
start the app.

## License

[MIT](LICENSE)

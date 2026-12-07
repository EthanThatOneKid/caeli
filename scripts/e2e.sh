#!/bin/sh
# Runs the end-to-end journey under Andromeda: Caeli and a fake GitHub on
# real ports, two people, their assistants over OAuth and MCP.
set -eu
exec andromeda run tests/e2e/run.ts

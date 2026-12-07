#!/bin/sh
# Runs the server locally with .env.local loaded.
set -eu
if [ -f .env.local ]; then set -a; . ./.env.local; set +a; fi
exec andromeda run server.tsx

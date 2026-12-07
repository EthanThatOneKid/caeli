#!/bin/sh
# Runs every test under Andromeda.
set -eu
exec andromeda run tests/run.ts

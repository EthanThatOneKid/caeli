#!/bin/sh
# Runs the tests under Linux Andromeda in WSL. On Windows, Andromeda (0.2.2 and
# earlier) doesn't parse JSX in imported .tsx modules (tryandromeda/andromeda#237); on Linux (CI, Fly) it does.
# Needs ~/andromeda in the WSL distro (see .github/workflows/ci.yml).
# Pass another entry point to run it instead, e.g. tests/e2e/run.ts.
set -eu
entry="${1:-tests/run.ts}"
wsl.exe -d "${WSL_DISTRO:-Ubuntu}" --cd "$(pwd -W)" -- sh -c "~/andromeda run $entry"

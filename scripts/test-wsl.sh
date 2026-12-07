#!/bin/sh
# Runs the tests under Linux Andromeda in WSL. On Windows, Andromeda 0.2.0
# doesn't parse JSX in imported .tsx modules; on Linux (CI, Fly) it does.
# Needs ~/andromeda in the WSL distro (see .github/workflows/ci.yml).
set -eu
wsl.exe -d "${WSL_DISTRO:-Ubuntu}" --cd "$(pwd -W)" -- sh -c '~/andromeda run tests/run.ts'

#!/bin/sh
# Fetches Persei at the commit pinned in andromeda.json into .persei/ for type
# checks. Its own files get @ts-nocheck: we check Caeli's code, not Persei's.
set -eu
commit=$(grep -o 'persei/[0-9a-f]\{40\}' andromeda.json | head -n 1 | cut -d/ -f2)
rm -rf .persei && mkdir -p .persei
curl -fsSL "https://codeload.github.com/tryandromeda/persei/tar.gz/$commit" | tar -xz -C .persei --strip-components=1
find .persei -name '*.ts' -o -name '*.tsx' | while read -r f; do
  printf '// @ts-nocheck\n' | cat - "$f" > "$f.tmp" && mv "$f.tmp" "$f"
done
echo "Persei $commit in .persei/"

#!/bin/sh
# Fetches Persei at a pinned commit into .persei/. Builds, tests and type checks
# all read it from there (see the persei paths in tsconfig.json, vitest.config.ts
# and the aliases in wrangler.jsonc). Its files get @ts-nocheck: we check
# Caeli's code, not Persei's.
set -eu
commit=2a5718d73de93d3e1921d24ac94de69145ecb158
if [ -f .persei/.commit ] && [ "$(cat .persei/.commit)" = "$commit" ]; then
  echo "Persei $commit already in .persei/"
  exit 0
fi
rm -rf .persei && mkdir -p .persei
curl -fsSL --retry 3 "https://codeload.github.com/tryandromeda/persei/tar.gz/$commit" | tar -xz -C .persei --strip-components=1
find .persei -name '*.ts' -o -name '*.tsx' | while read -r f; do
  printf '// @ts-nocheck\n' | cat - "$f" > "$f.tmp" && mv "$f.tmp" "$f"
done
echo "$commit" > .persei/.commit
echo "Persei $commit in .persei/"

#!/bin/sh
# Proves a backup restores: snapshots the live volume, restores the snapshot
# into a temporary volume, and has a throwaway machine check the database
# (integrity, schema version, row counts; never contents). Then removes the
# temporary volume and machine. The live volume and machine are never touched.
# Needs flyctl (signed in) and jq. Costs a few cents of machine time.
set -eu
app=caeli
region=lax
live=$(flyctl volumes list -a "$app" --json | jq -r '.[] | select(.name == "caeli_data") | .id')
echo "live volume: $live"

flyctl volumes snapshots create "$live" >/dev/null
snap=""
for _ in $(seq 1 60); do
  snap=$(flyctl volumes snapshots list "$live" --json | jq -r 'sort_by(.created_at) | last | select(.status == "created") | .id')
  [ -n "$snap" ] && break
  sleep 5
done
[ -n "$snap" ] || { echo "snapshot never finished" >&2; exit 1; }
echo "snapshot: $snap"

copy=$(flyctl volumes create caeli_restore_check --snapshot-id "$snap" -r "$region" -a "$app" --size 1 --yes --json | jq -r .id)
machine=""
cleanup() {
  [ -n "$machine" ] && flyctl machine destroy "$machine" -a "$app" --force >/dev/null 2>&1 || true
  flyctl volumes destroy "$copy" -a "$app" --yes >/dev/null 2>&1 || true
  echo "removed the temporary machine and volume"
}
trap cleanup EXIT
echo "restored copy: $copy"

check="apk add -q sqlite >/dev/null && sqlite3 /data/caeli.sqlite \"PRAGMA integrity_check; PRAGMA user_version;
  SELECT 'people', count(*) FROM people; SELECT 'thoughts', count(*) FROM thoughts;\" && echo CHECK-\$((40+2))"
machine=$(flyctl machine run alpine:3.20 -a "$app" -r "$region" --volume "$copy:/data" --restart no \
  --vm-memory 256 --name restore-check -- sh -c "$check" | grep -o 'Machine ID: [0-9a-f]*' | cut -d' ' -f3)

for _ in $(seq 1 40); do
  logs=$(flyctl logs -a "$app" -i "$machine" --no-tail 2>&1 || true)
  echo "$logs" | grep -q "CHECK-42\|Error:" && break
  sleep 5
done
result=$(echo "$logs" | grep -v Preparing | grep -E "\] *(ok|[0-9]+|people\|[0-9]+|thoughts\|[0-9]+|Error.*)$" | sed 's/^.*\] *//')
echo "$result"
echo "$result" | grep -qx ok || { echo "RESTORE CHECK FAILED" >&2; exit 1; }
echo "restore check passed"

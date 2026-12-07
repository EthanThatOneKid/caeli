#!/bin/sh
# Fly mounts the volume as root; hand it to the app user, then drop root.
set -eu
mkdir -p /data
chown -R caeli:caeli /data
exec setpriv --reuid=caeli --regid=caeli --init-groups andromeda run server.tsx

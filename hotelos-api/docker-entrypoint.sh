#!/bin/sh
set -e
# Hosts such as Render mount disks owned by root. Hand the data folder to the app user, then drop privileges.
if [ "$(id -u)" = "0" ]; then
  dir=$(dirname "${DATABASE_FILE:-/data/hotelos.db}")
  mkdir -p "$dir"
  chown -R node:node "$dir"
  exec setpriv --reuid=node --regid=node --init-groups "$@"
fi
exec "$@"

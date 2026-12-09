#!/bin/sh
set -eu

DB_PATH="${DATABASE_PATH:-/var/data/portfolio.sqlite}"
DATA_DIR="$(dirname "$DB_PATH")"

mkdir -p "$DATA_DIR"
chown node:node "$DATA_DIR"

# A restored SQLite database and its WAL sidecars may have been copied into
# the mounted volume by an operator while the service was stopped.
for file in "$DB_PATH" "$DB_PATH-wal" "$DB_PATH-shm" "$DB_PATH-journal"; do
  if [ -e "$file" ]; then
    chown node:node "$file"
  fi
done

exec gosu node node apps/api/dist/main.js

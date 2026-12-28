#!/usr/bin/env bash
# Puts a copy back. Everything except the database must be stopped; see docs/SERVER.md.
#   restore                       lists the copies
#   restore <name>                on a new server
#   restore <name> --replace      instead of the data that is here now
set -euo pipefail

copy="/backups/${1:-}"
if [ -z "${1:-}" ]; then
  ls -1 /backups
  exit
fi
for file in pet_tracker.dump traccar.dump media.tar.gz; do
  [ -f "$copy/$file" ] || { echo "$copy/$file does not exist." >&2; exit 1; }
done

query() { psql -v ON_ERROR_STOP=1 -d postgres -Atqc "$1"; }

in_use=$(query "SELECT count(*) FROM pg_stat_activity WHERE datname IN ('pet_tracker', 'traccar')")
if [ "$in_use" != 0 ]; then
  echo 'The databases are in use. Stop the other containers first.' >&2
  exit 1
fi
if [ "${2:-}" != --replace ]; then
  # Fails, and counts as empty, when there are no tables yet.
  users=$(psql -d pet_tracker -Atqc 'SELECT count(*) FROM users' 2>/dev/null || echo 0)
  if [ "$users" != 0 ]; then
    echo "There is data here ($users users). Add --replace to put the copy in its place." >&2
    exit 1
  fi
fi

for name in pet_tracker traccar; do
  query "DROP DATABASE IF EXISTS $name"
  query "CREATE DATABASE $name OWNER $name TEMPLATE template0"
  pg_restore --exit-on-error --dbname="$name" "$copy/$name.dump"
done
find /data/media -mindepth 1 -delete
# With the numbers of the owners, because the api runs as a user that this container does not know.
tar -xzf "$copy/media.tar.gz" -C /data/media --numeric-owner --same-owner
echo "Restored $1:"
psql -d pet_tracker -Atqc "
  SELECT (SELECT count(*) FROM users) || ' users, ' || (SELECT count(*) FROM pets) || ' pets, '
    || (SELECT count(*) FROM positions) || ' positions, last change '
    || coalesce((SELECT max(received_at) FROM positions)::text, 'none')"

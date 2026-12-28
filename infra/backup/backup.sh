#!/usr/bin/env bash
# Copies both databases and the photos into /backups/<date>, every night at 03:30.
#   backup        runs all the time
#   backup now    makes one copy and ends
set -euo pipefail
umask 077

DIR=/backups
KEEP_DAYS=14
AT=03:30

make_copy() {
  local name tmp status
  name=$(date +%Y-%m-%d_%H%M%S)
  tmp="$DIR/.unfinished"
  rm -rf "$tmp"
  mkdir -p "$tmp"
  pg_dump --format=custom --file="$tmp/pet_tracker.dump" pet_tracker
  pg_dump --format=custom --file="$tmp/traccar.dump" traccar
  status=0
  # 1: a photo was added or deleted meanwhile, which does not harm the rest.
  tar -czf "$tmp/media.tar.gz" -C /data/media . || status=$?
  [ "$status" -le 1 ]
  # A copy that cannot be read is worth nothing.
  pg_restore --list "$tmp/pet_tracker.dump" >/dev/null
  pg_restore --list "$tmp/traccar.dump" >/dev/null
  tar -tzf "$tmp/media.tar.gz" >/dev/null
  # Only a finished copy gets a name.
  mv "$tmp" "$DIR/$name"
  # The watchdog warns the admins when this stops coming.
  psql --quiet -v ON_ERROR_STOP=1 -d pet_tracker -c "
    INSERT INTO worker_heartbeats (name, last_beat_at) VALUES ('backup', now())
    ON CONFLICT (name) DO UPDATE SET last_beat_at = excluded.last_beat_at"
  # Deleted only after a new one is there, so the last copies stay when something breaks.
  find "$DIR" -mindepth 1 -maxdepth 1 -type d -name '20*_*' -mtime "+$((KEEP_DAYS - 1))" \
    -exec rm -rf {} +
  echo "Backup $name: $(du -sh "$DIR/$name" | cut -f1)"
}

if [ "${1:-}" = now ]; then
  make_copy
  exit
fi

while true; do
  recent=$(find "$DIR" -mindepth 1 -maxdepth 1 -type d -name '20*_*' -mmin -1500 | head -1)
  if [ -n "$recent" ]; then
    next=$(date -d "today $AT" +%s)
    now=$(date +%s)
    [ "$next" -gt "$now" ] || next=$(date -d "tomorrow $AT" +%s)
    sleep $((next - now))
  fi
  # A new process, because `set -e` does not work inside a condition.
  until bash "$0" now; do
    echo 'The backup failed. Trying again in 15 minutes.' >&2
    sleep 900
  done
done

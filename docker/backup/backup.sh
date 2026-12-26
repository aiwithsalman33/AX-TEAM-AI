#!/bin/sh
# Dumps the database, copies it off the server and removes old copies.
set -eu
umask 077
days="${BACKUP_KEEP_DAYS:-14}"
name="app-$(date -u +%Y%m%dT%H%M%SZ).dump"

trap 'rm -f "/backups/$name.part"' EXIT
pg_dump --format=custom --file="/backups/$name.part"
pg_restore --list "/backups/$name.part" > /dev/null
mv "/backups/$name.part" "/backups/$name"
echo "Created $name ($(du -h "/backups/$name" | cut -f1))"

# Old copies are removed only after a new one exists.
find /backups -name 'app-*.dump' -mtime "+$((days - 1))" -delete

if [ -n "${BACKUP_REMOTE:-}" ]; then
  rclone copyto "/backups/$name" "$BACKUP_REMOTE/$name"
  rclone delete --min-age "${days}d" --include 'app-*.dump' "$BACKUP_REMOTE"
  echo "Copied $name off the server"
else
  echo "WARNING: BACKUP_REMOTE is not set, so this backup exists only on this server" >&2
fi

#!/bin/sh
# Copies every backup that is not there yet, then removes old copies.
set -eu
if [ -z "${BACKUP_REMOTE:-}" ]; then
  echo "WARNING: BACKUP_REMOTE is not set, so backups exist only on this server" >&2
  exit 0
fi
rclone copy --include 'app-*.dump' /backups "$BACKUP_REMOTE"
rclone delete --min-age "${BACKUP_KEEP_DAYS:-14}d" --include 'app-*.dump' "$BACKUP_REMOTE"
touch /backups/.offsite
echo "Copied the backups off the server"

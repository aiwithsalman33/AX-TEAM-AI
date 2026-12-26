#!/bin/sh
# Dumps the database, removes old dumps and copies the new one off the server.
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

offsite.sh

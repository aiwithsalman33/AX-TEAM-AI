#!/bin/sh
# Makes one backup a day. After a restart it waits until the last one is a day old.
trap 'exit 0' TERM INT
while true; do
  if [ -z "$(find /backups -name 'app-*.dump' -mmin -1430)" ]; then
    backup.sh || echo "BACKUP FAILED, trying again in 10 minutes" >&2
  elif [ -n "${BACKUP_REMOTE:-}" ] && [ -n "$(find /backups -name 'app-*.dump' -newer /backups/.offsite 2>&1)" ]; then
    offsite.sh || echo "OFF-SITE COPY FAILED, trying again in 10 minutes" >&2
  fi
  sleep 600 &
  wait $!
done

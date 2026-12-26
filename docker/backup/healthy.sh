#!/bin/sh
# Healthy when there is a recent backup and, if configured, a recent off-site copy.
[ -n "$(find /backups -name 'app-*.dump' -mmin -1560)" ] || exit 1
[ -z "${BACKUP_REMOTE:-}" ] || [ -n "$(find /backups -name .offsite -mmin -1560)" ]

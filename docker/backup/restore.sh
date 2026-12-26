#!/bin/sh
# Restores into a new database, then swaps it in. The current data is kept in
# another database until you delete it. Stop the app first.
set -eu
file="${1:?Usage: restore.sh app-YYYYMMDDTHHMMSSZ.dump}"
case "$file" in /*) ;; *) file="/backups/$file" ;; esac
[ -f "$file" ] || { echo "Not found: $file" >&2; exit 1; }
export PGUSER=postgres PGPASSWORD="${DB_SUPERUSER_PASSWORD:?}" PGDATABASE=postgres
old="app_before_$(date -u +%Y%m%d%H%M%S)"

psql -qv ON_ERROR_STOP=1 -c 'drop database if exists app_restoring' -c 'create database app_restoring owner app_migrator'
pg_restore --exit-on-error --dbname=app_restoring "$file"
psql -qv ON_ERROR_STOP=1 <<SQL
revoke all on database app_restoring from public;
grant connect on database app_restoring to app_user, app_auth, app_backup;
select pg_terminate_backend(pid) from pg_stat_activity where datname = 'app' \g /dev/null
alter database app rename to $old;
alter database app_restoring rename to app;
SQL
echo "Restored $(basename "$file"). The previous data is in the database $old"

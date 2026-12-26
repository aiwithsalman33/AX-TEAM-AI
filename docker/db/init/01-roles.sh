#!/bin/sh
# Runs once, as the superuser, when the database volume is first created.
set -eu

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v migrator_pw="$DB_MIGRATOR_PASSWORD" \
  -v app_pw="$DB_APP_PASSWORD" \
  -v auth_pw="$DB_AUTH_PASSWORD" \
  -v backup_pw="$DB_BACKUP_PASSWORD" <<'SQL'
-- Owns the tables. Used only by the one-off migration job.
create role app_migrator login password :'migrator_pw' nosuperuser nocreatedb nocreaterole bypassrls;
-- The app. Always subject to row-level security.
create role app_user login password :'app_pw' nosuperuser nocreatedb nocreaterole nobypassrls;
-- Better Auth. Reaches the auth schema and little else.
create role app_auth login password :'auth_pw' nosuperuser nocreatedb nocreaterole nobypassrls;
-- Owns the security-definer functions. Nobody can log in as it.
create role app_definer nologin nosuperuser nocreatedb nocreaterole nobypassrls;
-- Read-only. pg_dump fails if row-level security applies to it.
create role app_backup login password :'backup_pw' nosuperuser nocreatedb nocreaterole bypassrls;

grant app_definer to app_migrator;
grant pg_read_all_data to app_backup;

select format('alter database %I owner to app_migrator', current_database()) \gexec
select format('revoke all on database %I from public', current_database()) \gexec
select format('grant connect on database %I to app_user, app_auth, app_backup', current_database()) \gexec
SQL

# The database with its role setup built in, for hosts that replace the
# repository folder on every deployment.
FROM postgres:19.0-alpine
COPY --chmod=755 init/01-roles.sh /docker-entrypoint-initdb.d/

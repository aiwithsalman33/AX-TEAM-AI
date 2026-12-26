# Caddy with its configuration built in, for hosts that replace the repository
# folder on every deployment. Port 8080 needs no special rights.
FROM caddy:2.11.9-alpine
RUN setcap -r /usr/bin/caddy
COPY Caddyfile.prod /etc/caddy/Caddyfile
USER nobody
EXPOSE 8080

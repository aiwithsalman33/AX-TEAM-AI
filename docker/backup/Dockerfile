FROM postgres:19.0-alpine
RUN apk add --no-cache rclone && mkdir /backups && chown postgres:postgres /backups
COPY --chmod=755 backup.sh restore.sh schedule.sh /usr/local/bin/
USER postgres
VOLUME /backups
HEALTHCHECK --interval=5m --timeout=10s --start-period=2m --retries=3 \
  CMD test -n "$(find /backups -name 'app-*.dump' -mmin -1560)"
ENTRYPOINT []
CMD ["schedule.sh"]

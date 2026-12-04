#!/usr/bin/env bash
# ============================================================
# Database backup for a self-hosted install.
#
# Self-hosted Supabase on the same server (default):
#   BACKUP_DIR=/var/backups/wacrm KEEP_DAYS=14 ./scripts/backup.sh
# Any other Postgres:
#   DATABASE_URL='postgres://postgres:PASS@host:5432/postgres' ./scripts/backup.sh
#
# Writes a compressed custom-format dump (restore with pg_restore) of
# the public, auth and storage schemas, and deletes dumps older than
# KEEP_DAYS. Uploaded files live in the Supabase storage volume
# (supabase-project/volumes/storage) — back that directory up too.
#
# Example crontab (03:15 every night):
#   15 3 * * * cd /opt/wacrm && BACKUP_DIR=/var/backups/wacrm ./scripts/backup.sh >> /var/log/wacrm-backup.log 2>&1
# ============================================================
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-./backups}"
KEEP_DAYS="${KEEP_DAYS:-14}"
mkdir -p "$BACKUP_DIR"
BACKUP_DIR="$(cd "$BACKUP_DIR" && pwd)"
name="wacrm-$(date -u +%Y%m%d-%H%M%S).dump"
SCHEMAS=(-n public -n auth -n storage)

if [ -n "${DATABASE_URL:-}" ]; then
  if command -v pg_dump >/dev/null 2>&1; then
    pg_dump "$DATABASE_URL" -Fc "${SCHEMAS[@]}" -f "$BACKUP_DIR/$name"
  else
    docker run --rm --network host -v "$BACKUP_DIR:/backup" postgres:17-alpine \
      pg_dump "$DATABASE_URL" -Fc "${SCHEMAS[@]}" -f "/backup/$name"
  fi
else
  DB_CONTAINER="${DB_CONTAINER:-supabase-db}"
  docker exec "$DB_CONTAINER" pg_dump -U postgres -d postgres -Fc "${SCHEMAS[@]}" > "$BACKUP_DIR/$name"
fi

find "$BACKUP_DIR" -name 'wacrm-*.dump' -mtime +"$KEEP_DAYS" -delete
echo "✓ backup written: $BACKUP_DIR/$name ($(du -h "$BACKUP_DIR/$name" | cut -f1))"

#!/usr/bin/env bash
# ============================================================
# One-command update for a self-hosted install:
#   preflight → backup → git pull → migrations → rebuild → health check
#
#   ./scripts/deploy.sh
#
# Compose files: docker-compose.yml, plus docker-compose.server.yml when
# it exists (server-specific overrides such as nginx-proxy VIRTUAL_HOST).
# Override with COMPOSE_FILES, e.g.
#   COMPOSE_FILES="docker-compose.yml deploy/docker-compose.prod.yml" ./scripts/deploy.sh
#
# Other knobs (environment variables):
#   BACKUP_DIR=~/backups/wacrm  where the database dump goes
#   KEEP_DAYS=14                 dumps older than this are deleted
#   SKIP_BACKUP=1                skip the backup (not recommended)
#   SKIP_PULL=1                  deploy the code that is already checked out
#   DB_CONTAINER=supabase-db     self-hosted Supabase database container
#
# Stops at the first error. Migrations run one file per transaction, so
# a failing file is rolled back and the running app is left untouched.
# ============================================================
set -euo pipefail

cd "$(dirname "$0")/.."
ROOT="$(pwd)"

DB_CONTAINER="${DB_CONTAINER:-supabase-db}"
BACKUP_DIR="${BACKUP_DIR:-$HOME/backups/wacrm}"
KEEP_DAYS="${KEEP_DAYS:-14}"

step() { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m!  %s\033[0m\n' "$*"; }
die() {
  printf '\033[1;31mx  %s\033[0m\n' "$*" >&2
  exit 1
}

# ---------- compose files ----------
if [ -z "${COMPOSE_FILES:-}" ]; then
  COMPOSE_FILES="docker-compose.yml"
  [ -f docker-compose.server.yml ] && COMPOSE_FILES="$COMPOSE_FILES docker-compose.server.yml"
fi
COMPOSE_ARGS=()
for f in $COMPOSE_FILES; do
  [ -f "$f" ] || die "Compose file not found: $f"
  COMPOSE_ARGS+=(-f "$f")
done
dc() { docker compose "${COMPOSE_ARGS[@]}" "$@"; }

# ---------- 1. preflight ----------
step "Preflight"
command -v docker >/dev/null || die "docker is not installed."
docker compose version >/dev/null 2>&1 || die "docker compose (v2) is not available."
[ -f .env.local ] || die ".env.local is missing in $ROOT."
echo "Folder : $ROOT"
echo "Compose: $COMPOSE_FILES"

if [ "${SKIP_PULL:-}" != "1" ]; then
  git rev-parse --is-inside-work-tree >/dev/null 2>&1 || die "$ROOT is not a git checkout."
  if ! git diff --quiet || ! git diff --cached --quiet; then
    git status --short --untracked-files=no
    die "Tracked files have local changes. Commit or stash them first (git stash)."
  fi
fi

USE_DB_CONTAINER=1
if [ -n "${DATABASE_URL:-}" ]; then
  USE_DB_CONTAINER=0
  echo "Database: DATABASE_URL"
else
  [ "$(docker inspect -f '{{.State.Running}}' "$DB_CONTAINER" 2>/dev/null)" = "true" ] ||
    die "Container '$DB_CONTAINER' is not running. Start Supabase first, or set DATABASE_URL."
  echo "Database: container $DB_CONTAINER"

  # Guard: an existing database whose migrations were applied by hand has
  # no ledger; migrate.sh would then re-run every file from 001.
  q() { docker exec -i "$DB_CONTAINER" psql -U postgres -d postgres -At -X -c "$1"; }
  has_ledger=$(q "SELECT to_regclass('public.wacrm_schema_migrations') IS NOT NULL")
  has_app=$(q "SELECT to_regclass('public.contacts') IS NOT NULL")
  ledger_rows=0
  [ "$has_ledger" = "t" ] && ledger_rows=$(q "SELECT count(*) FROM public.wacrm_schema_migrations")
  if [ "$has_app" = "t" ] && [ "$ledger_rows" = "0" ]; then
    die "The database already has app tables but no migration ledger (public.wacrm_schema_migrations).
   Record the migrations that are already applied before deploying, e.g.:
     docker exec -i $DB_CONTAINER psql -U postgres -c \"CREATE TABLE IF NOT EXISTS public.wacrm_schema_migrations (filename TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()); INSERT INTO public.wacrm_schema_migrations (filename) VALUES ('001_....sql'), ... ON CONFLICT DO NOTHING;\""
  fi
  [ "$ledger_rows" != "0" ] &&
    echo "Last applied migration: $(q "SELECT filename FROM public.wacrm_schema_migrations ORDER BY filename DESC LIMIT 1")"
fi

avail_mb=$(awk '/MemAvailable/ {print int($2/1024)}' /proc/meminfo 2>/dev/null || echo 0)
if [ "${avail_mb:-0}" -gt 0 ] && [ "$avail_mb" -lt 2500 ]; then
  warn "Only ${avail_mb} MB RAM available; the Next.js build needs ~2-3 GB and may be slow or get killed."
fi

# ---------- 2. backup ----------
if [ "${SKIP_BACKUP:-}" = "1" ]; then
  warn "Backup skipped (SKIP_BACKUP=1)."
else
  step "Backup database → $BACKUP_DIR"
  BACKUP_DIR="$BACKUP_DIR" KEEP_DAYS="$KEEP_DAYS" DB_CONTAINER="$DB_CONTAINER" ./scripts/backup.sh
fi

# ---------- 3. pull ----------
if [ "${SKIP_PULL:-}" != "1" ]; then
  step "git pull"
  before=$(git rev-parse HEAD)
  git pull --ff-only
  after=$(git rev-parse HEAD)
  if [ "$before" = "$after" ]; then
    echo "Already up to date ($(git log --oneline -1))."
  else
    git log --oneline "$before..$after"
    # This script may itself have changed: continue with the new version.
    if ! git diff --quiet "$before" "$after" -- scripts/deploy.sh; then
      echo "deploy.sh changed — restarting with the new version."
      exec env SKIP_PULL=1 SKIP_BACKUP=1 ./scripts/deploy.sh
    fi
  fi
fi

# ---------- 4. migrations ----------
step "Database migrations"
if [ "$USE_DB_CONTAINER" = "1" ]; then
  DB_CONTAINER="$DB_CONTAINER" ./scripts/migrate.sh
else
  ./scripts/migrate.sh
fi

# ---------- 5. build + restart ----------
step "Build and restart the app (a few minutes)"
dc up -d --build --remove-orphans
# cron.sh is bind-mounted and read once at start: restart to pick up changes.
if dc ps --services 2>/dev/null | grep -qx cron; then
  dc restart cron >/dev/null
fi

# ---------- 6. health check ----------
step "Waiting for the app to become healthy"
app_id=$(dc ps -q app)
[ -n "$app_id" ] || die "The app container is not running. Check: docker compose ${COMPOSE_ARGS[*]} logs app"
status=""
for _ in $(seq 1 40); do
  status=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$app_id")
  case "$status" in
  healthy | running) break ;;
  unhealthy | exited | dead) break ;;
  esac
  sleep 3
done
if [ "$status" != "healthy" ] && [ "$status" != "running" ]; then
  dc logs --tail=40 app || true
  die "The app is '$status'. See the logs above. The database backup is in $BACKUP_DIR."
fi
echo "App: $status"

# Free the disk space taken by the previous image layers.
docker image prune -f >/dev/null 2>&1 || true

step "Done — $(git log --oneline -1 2>/dev/null || echo deployed)"
dc ps

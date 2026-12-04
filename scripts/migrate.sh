#!/usr/bin/env bash
# ============================================================
# Apply supabase/migrations/*.sql in order, each file once.
#
# Self-hosted Supabase on the same server (default):
#   ./scripts/migrate.sh                     # uses container "supabase-db"
#   DB_CONTAINER=my-db ./scripts/migrate.sh  # other container name
#
# Any other Postgres (e.g. hosted Supabase):
#   DATABASE_URL='postgres://postgres:PASS@host:5432/postgres' ./scripts/migrate.sh
#
# Applied files are recorded in public.wacrm_schema_migrations, so a
# re-run only applies new files. Each file runs in one transaction and
# the script stops at the first error.
# ============================================================
set -euo pipefail

cd "$(dirname "$0")/.."
DIR="supabase/migrations"

if [ -n "${DATABASE_URL:-}" ]; then
  if command -v psql >/dev/null 2>&1; then
    run() { psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -X "$@"; }
  else
    run() { docker run --rm -i --network host postgres:17-alpine psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -X "$@"; }
  fi
  echo "Target: DATABASE_URL"
else
  DB_CONTAINER="${DB_CONTAINER:-supabase-db}"
  if ! docker inspect "$DB_CONTAINER" >/dev/null 2>&1; then
    echo "Container '$DB_CONTAINER' not found. Start Supabase first, or set DATABASE_URL." >&2
    exit 1
  fi
  run() { docker exec -i "$DB_CONTAINER" psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q -X "$@"; }
  echo "Target: container $DB_CONTAINER"
fi

run -c "CREATE TABLE IF NOT EXISTS public.wacrm_schema_migrations (
          filename TEXT PRIMARY KEY,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        ALTER TABLE public.wacrm_schema_migrations ENABLE ROW LEVEL SECURITY;"

applied=$(run -At -c "SELECT filename FROM public.wacrm_schema_migrations")

count=0
for path in "$DIR"/*.sql; do
  file=$(basename "$path")
  if grep -qxF "$file" <<<"$applied"; then
    continue
  fi
  echo "→ applying $file"
  # SQL is streamed on stdin so the same command works for docker exec.
  run --single-transaction -f - < "$path"
  run -c "INSERT INTO public.wacrm_schema_migrations (filename) VALUES ('$file')"
  count=$((count + 1))
done

echo "✓ done — $count new migration(s) applied."

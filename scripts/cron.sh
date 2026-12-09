#!/bin/sh
# Minimal scheduler for docker-compose.yml's `cron` service.
# Calls the app's cron endpoints with the shared secret:
#   every minute — /api/automations/cron, /api/flows/cron, /api/social/cron,
#                  /api/inbox/cron
#   every hour   — /api/billing/cron
# Uses busybox wget only (no packages to install).
set -u
APP_URL="${APP_URL:-http://app:3000}"

if [ -z "${AUTOMATION_CRON_SECRET:-}" ]; then
  echo "[cron] AUTOMATION_CRON_SECRET is not set; scheduler idle."
  exec sleep infinity
fi

hit() {
  out=$(wget -q -T 55 -O - --header "x-cron-secret: ${AUTOMATION_CRON_SECRET}" "${APP_URL}$1" 2>&1) \
    || echo "[cron] $(date -u +%FT%TZ) $1 failed: ${out}"
}

echo "[cron] started; target ${APP_URL}"
last_hour=""
while true; do
  hit /api/automations/cron
  hit /api/flows/cron
  hit /api/social/cron
  hit /api/inbox/cron
  hour=$(date -u +%Y%m%d%H)
  if [ "$hour" != "$last_hour" ]; then
    hit /api/billing/cron
    last_hour="$hour"
  fi
  sleep 60
done

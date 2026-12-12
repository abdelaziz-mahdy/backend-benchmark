#!/bin/sh
# Cache config/routes/events (php artisan optimize), migrate, then serve with
# Laravel Octane on FrankenPHP: 20 workers, one DB connection each.
set -e
# A per-container key; the API uses no cookies, sessions or encryption.
APP_KEY="${APP_KEY:-base64:$(head -c 32 /dev/urandom | base64)}"
export APP_KEY
php artisan optimize
# Migrations run once, here, before any worker starts. Retry while the
# database comes up (up to 60 s).
tries=0
until php artisan migrate --force; do
  tries=$((tries + 1))
  [ "$tries" -ge 30 ] && exit 1
  sleep 2
done
exec php artisan octane:start --server=frankenphp --host=0.0.0.0 --port=8000 \
  --workers=20 --caddyfile=Caddyfile

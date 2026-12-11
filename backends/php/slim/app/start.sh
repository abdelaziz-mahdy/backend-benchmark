#!/bin/sh
# Create the table, then serve with FrankenPHP in worker mode.
set -e
php bin/migrate.php
exec frankenphp run --config /app/Caddyfile

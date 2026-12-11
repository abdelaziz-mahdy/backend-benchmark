#!/bin/sh
# Create the table in one process, then serve with Puma in cluster mode.
set -e
bundle exec ruby migrate.rb
exec bundle exec puma -C puma.rb config.ru

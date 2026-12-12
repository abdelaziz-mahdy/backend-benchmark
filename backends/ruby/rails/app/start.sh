#!/bin/sh
# Create or migrate the schema in one process, then serve with Puma in
# cluster mode, so workers never race on migrations.
set -e
bin/rails db:prepare
exec bundle exec puma -C config/puma.rb

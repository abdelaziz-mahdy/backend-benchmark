# frozen_string_literal: true

# Creates the table once, in a single process, before Puma forks its workers.
require_relative "db"

attempts = 0
begin
  conn = PG.connect(**DB::PARAMS)
  conn.exec(DB::CREATE_TABLE)
  conn.close
rescue PG::ConnectionBad => e
  attempts += 1
  raise if attempts >= 30

  warn "migrate: database not ready (#{e.message.strip}), retrying"
  sleep 1
  retry
end

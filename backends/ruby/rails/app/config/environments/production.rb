# frozen_string_literal: true

require "active_support/core_ext/integer/time"

Rails.application.configure do
  config.enable_reloading = false
  config.eager_load = true
  config.consider_all_requests_local = false

  # Plain HTTP inside the compose network; no SSL redirect or HSTS.
  config.assume_ssl = false
  config.force_ssl = false

  # Warnings and errors only: no per-request "Started/Completed" lines.
  config.log_level = :warn
  config.logger = ActiveSupport::TaggedLogging.logger($stdout)
  config.active_support.report_deprecations = false

  config.i18n.fallbacks = true
  config.active_record.dump_schema_after_migration = false
  config.active_record.attributes_for_inspect = [:id]
end

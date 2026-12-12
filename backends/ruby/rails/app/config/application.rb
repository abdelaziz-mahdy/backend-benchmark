# frozen_string_literal: true

require_relative "boot"

require "rails"
require "active_model/railtie"
require "active_record/railtie"
require "action_controller/railtie"

Bundler.require(*Rails.groups)

module Benchmark
  class Application < Rails::Application
    config.load_defaults 8.1
    config.api_only = true

    # Requests arrive as "benchmark:8000" or "127.0.0.1:18xxx"; allow any host.
    config.hosts.clear
  end
end

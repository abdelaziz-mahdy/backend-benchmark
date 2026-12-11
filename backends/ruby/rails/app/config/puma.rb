# frozen_string_literal: true

# One worker process per core; RAILS_MAX_THREADS threads each, matching the
# ActiveRecord pool per worker (config/database.yml), so 20 connections in total.
max_threads = Integer(ENV.fetch("RAILS_MAX_THREADS", 10))

workers Integer(ENV.fetch("BENCH_CPUS", "2"))
threads max_threads, max_threads
port 8000
environment ENV.fetch("RAILS_ENV", "production")

# Boot Rails once, then fork. No connection is opened while booting, and
# Rails drops any inherited pool in each forked worker.
preload_app!

# frozen_string_literal: true

# One worker process per core; 10 threads each, matching the 10-connection
# DB pool per worker, so 20 connections in total.
workers Integer(ENV.fetch("BENCH_CPUS", "2"))
threads 10, 10
port 8000
environment "production"
preload_app!

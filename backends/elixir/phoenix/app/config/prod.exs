import Config

# No force_ssl: the benchmark talks plain HTTP to host "benchmark" or
# 127.0.0.1, and force_ssl would redirect those requests to https.

# No per-request logging: Phoenix logs requests at :info.
config :logger, level: :warning

# Runtime production configuration, including reading
# of environment variables, is done on config/runtime.exs.

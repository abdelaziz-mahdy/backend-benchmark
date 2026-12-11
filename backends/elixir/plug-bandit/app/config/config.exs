import Config

# No per-request logging: Bandit does not log requests, and only warnings
# and errors reach the console.
config :logger, level: :warning

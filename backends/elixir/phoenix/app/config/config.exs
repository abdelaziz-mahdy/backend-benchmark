# This file is responsible for configuring your application
# and its dependencies with the aid of the Config module.
#
# This configuration file is loaded before any dependency and
# is restricted to this project.

# General application configuration
import Config

config :notes,
  ecto_repos: [Notes.Repo],
  generators: [timestamp_type: :utc_datetime]

# Configure the endpoint
config :notes, NotesWeb.Endpoint,
  url: [host: "localhost"],
  adapter: Bandit.PhoenixAdapter,
  render_errors: [
    formats: [json: NotesWeb.ErrorJSON],
    layout: false
  ],
  pubsub_server: Notes.PubSub,
  live_view: [signing_salt: "YIXW3vlh"]

# Configure Elixir's Logger
config :logger, :default_formatter,
  format: "$time $metadata[$level] $message\n",
  metadata: [:request_id]

# Use Jason for JSON parsing in Phoenix
config :phoenix, :json_library, Jason

# Only the production config ships with this benchmark app (no dev/test
# configs, so no development secret_key_base is committed).
if config_env() == :prod, do: import_config("prod.exs")

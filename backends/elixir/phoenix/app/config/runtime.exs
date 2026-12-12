import Config

# config/runtime.exs is executed for all environments, including
# during releases. bin/server sets PHX_SERVER=true.
if System.get_env("PHX_SERVER") do
  config :notes, NotesWeb.Endpoint, server: true
end

config :notes, NotesWeb.Endpoint, http: [port: String.to_integer(System.get_env("PORT", "8000"))]

# The app_mix login tokens (NotesWeb.Token): HS256 with the benchmark's secret.
config :joken, default_signer: [signer_alg: "HS256", key_octet: System.get_env("JWT_SECRET", "")]

if config_env() == :prod do
  config :notes, Notes.Repo,
    hostname: System.get_env("DATABASE_HOST", "db"),
    port: String.to_integer(System.get_env("DATABASE_PORT", "5432")),
    database: System.get_env("DATABASE_NAME", "postgres"),
    username: System.get_env("DATABASE_USER", "postgres"),
    password: System.get_env("DATABASE_PASSWORD", "postgres"),
    pool_size: String.to_integer(System.get_env("POOL_SIZE", "20"))

  # No cookies or sessions are used by this API; when SECRET_KEY_BASE is not
  # set, a random one is generated at boot so no secret is committed.
  secret_key_base =
    System.get_env("SECRET_KEY_BASE") || Base.encode64(:crypto.strong_rand_bytes(48))

  config :notes, :dns_cluster_query, System.get_env("DNS_CLUSTER_QUERY")

  config :notes, NotesWeb.Endpoint,
    url: [host: System.get_env("PHX_HOST", "localhost"), port: 8000, scheme: "http"],
    http: [ip: {0, 0, 0, 0}],
    secret_key_base: secret_key_base
end

defmodule Notes.Application do
  @moduledoc false
  use Application
  require Logger

  @impl true
  def start(_type, _args) do
    env = &System.get_env/2

    # The app_mix token signer (HS256, JWT_SECRET), built once and read by
    # Notes.AppRouter on every request. Only the key is kept, never a token.
    :persistent_term.put(:jwt_signer, Joken.Signer.create("HS256", env.("JWT_SECRET", "")))

    db_opts = [
      name: Notes.DB,
      hostname: env.("DATABASE_HOST", "db"),
      port: String.to_integer(env.("DATABASE_PORT", "5432")),
      database: env.("DATABASE_NAME", "postgres"),
      username: env.("DATABASE_USER", "postgres"),
      password: env.("DATABASE_PASSWORD", "postgres"),
      pool_size: 20
    ]

    {:ok, sup} =
      Supervisor.start_link([{Postgrex, db_opts}], strategy: :one_for_one, name: Notes.Supervisor)

    # Create the table before the HTTP server starts, so /health and the
    # note routes never see a missing table.
    create_table!(30)

    {:ok, _} =
      Supervisor.start_child(sup, {Bandit, plug: Notes.Router, port: 8000, ip: {0, 0, 0, 0}})

    {:ok, sup}
  end

  defp create_table!(tries) do
    Postgrex.query!(
      Notes.DB,
      "CREATE TABLE IF NOT EXISTS notes (id SERIAL PRIMARY KEY, title TEXT NOT NULL, content TEXT NOT NULL)",
      []
    )
  rescue
    e in [DBConnection.ConnectionError, Postgrex.Error] ->
      if tries <= 1, do: reraise(e, __STACKTRACE__)
      Logger.warning("database not ready: #{Exception.message(e)}")
      Process.sleep(1000)
      create_table!(tries - 1)
  end
end

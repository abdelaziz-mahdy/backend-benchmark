defmodule Notes.Release do
  @moduledoc """
  Used for executing DB release tasks when run in production without Mix
  installed. The container runs `bin/migrate` before `bin/server`.
  """
  require Logger
  @app :notes

  def migrate, do: migrate(30)

  defp migrate(tries) do
    load_app()

    for repo <- repos() do
      {:ok, _, _} = Ecto.Migrator.with_repo(repo, &Ecto.Migrator.run(&1, :up, all: true))
    end
  rescue
    # The database can still be starting up; retry for about 30 s.
    e in [DBConnection.ConnectionError, Postgrex.Error] ->
      if tries <= 1, do: reraise(e, __STACKTRACE__)
      Logger.warning("migrate: database not ready: #{Exception.message(e)}")
      Process.sleep(1000)
      migrate(tries - 1)
  end

  def rollback(repo, version) do
    load_app()
    {:ok, _, _} = Ecto.Migrator.with_repo(repo, &Ecto.Migrator.run(&1, :down, to: version))
  end

  defp repos do
    Application.fetch_env!(@app, :ecto_repos)
  end

  defp load_app do
    # Many platforms require SSL when connecting to the database
    Application.ensure_all_started(:ssl)
    Application.ensure_loaded(@app)
  end
end

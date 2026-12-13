defmodule Notes.MixProject do
  use Mix.Project

  def project do
    [
      app: :notes,
      version: "0.1.0",
      elixir: "~> 1.20",
      start_permanent: Mix.env() == :prod,
      deps: deps(),
      releases: [notes: [include_executables_for: [:unix]]]
    ]
  end

  def application do
    [extra_applications: [:logger], mod: {Notes.Application, []}]
  end

  defp deps do
    [
      {:bandit, "1.16.0"},
      {:plug, "1.20.6"},
      {:postgrex, "0.23.0"},
      {:jason, "1.4.5"},
      {:joken, "2.8.0"}
    ]
  end
end

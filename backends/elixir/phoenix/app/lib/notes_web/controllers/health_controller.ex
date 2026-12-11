defmodule NotesWeb.HealthController do
  use NotesWeb, :controller

  def show(conn, _params) do
    if Notes.Notes.ready?() do
      json(conn, %{status: "ok"})
    else
      conn |> put_status(503) |> json(%{status: "unavailable"})
    end
  end
end

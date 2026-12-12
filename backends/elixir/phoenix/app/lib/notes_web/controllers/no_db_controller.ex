defmodule NotesWeb.NoDbController do
  use NotesWeb, :controller

  def show(conn, _params), do: json(conn, %{message: "Hello, World!"})
end

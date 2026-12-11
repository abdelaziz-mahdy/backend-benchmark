defmodule NotesWeb.NoteController do
  use NotesWeb, :controller
  alias Notes.Notes

  @max_id 9_223_372_036_854_775_807

  def index(conn, params) do
    limit = params |> Map.get("limit") |> non_negative(20) |> min(1000)
    offset = params |> Map.get("offset") |> non_negative(0)
    json(conn, Notes.list_notes(limit, offset))
  end

  def create(conn, params) do
    case Notes.create_note(params) do
      {:ok, note} ->
        conn |> put_status(:created) |> json(note)

      {:error, changeset} ->
        conn
        |> put_status(:unprocessable_entity)
        |> json(%{errors: Ecto.Changeset.traverse_errors(changeset, &elem(&1, 0))})
    end
  end

  def show(conn, %{"id" => id}) do
    with {id, ""} when id > 0 and id <= @max_id <- Integer.parse(id),
         %{} = note <- Notes.get_note(id) do
      json(conn, note)
    else
      _ -> conn |> put_status(:not_found) |> json(%{detail: "Not found"})
    end
  end

  defp non_negative(nil, default), do: default

  defp non_negative(value, default) do
    case Integer.parse(value) do
      {n, ""} when n >= 0 -> n
      _ -> default
    end
  end
end

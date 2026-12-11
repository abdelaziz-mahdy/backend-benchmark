defmodule Notes.Notes do
  @moduledoc "The notes context."
  import Ecto.Query
  alias Notes.Repo
  alias Notes.Notes.Note

  def list_notes(limit, offset) do
    Repo.all(from n in Note, order_by: n.id, limit: ^limit, offset: ^offset)
  end

  def get_note(id), do: Repo.get(Note, id)

  def create_note(attrs) do
    %Note{} |> Note.changeset(attrs) |> Repo.insert()
  end

  @doc "True once the database answers and the notes table exists."
  def ready? do
    Repo.exists?(Note)
    true
  rescue
    _ -> false
  end
end

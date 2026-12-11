defmodule Notes.Notes.Note do
  use Ecto.Schema
  import Ecto.Changeset

  @derive {Jason.Encoder, only: [:id, :title, :content]}
  schema "notes" do
    field :title, :string
    field :content, :string
  end

  def changeset(note, attrs) do
    note
    |> cast(attrs, [:title, :content])
    |> validate_required([:title, :content])
  end
end

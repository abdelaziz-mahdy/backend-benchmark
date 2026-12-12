defmodule Notes.Feed.Post do
  use Ecto.Schema
  import Ecto.Changeset

  @derive {Jason.Encoder, only: [:id, :user_id, :title, :body, :created_at]}
  schema "post" do
    field :user_id, :integer
    field :title, :string
    field :body, :string
    # Set by the column's DEFAULT now(); Postgres returns it on insert.
    field :created_at, :utc_datetime_usec, read_after_writes: true
  end

  def changeset(post, attrs) do
    post
    |> cast(attrs, [:title, :body])
    |> validate_required([:title, :body])
    |> validate_length(:title, min: 1, max: 200)
    |> validate_length(:body, min: 1, max: 5000)
  end
end

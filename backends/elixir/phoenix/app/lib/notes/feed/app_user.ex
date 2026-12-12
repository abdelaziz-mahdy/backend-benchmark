defmodule Notes.Feed.AppUser do
  use Ecto.Schema

  @primary_key {:id, :integer, autogenerate: false}
  schema "app_user" do
    field :name, :string
    field :email, :string
    field :bio, :string
  end
end

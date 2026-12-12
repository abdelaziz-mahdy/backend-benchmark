defmodule Notes.Feed do
  @moduledoc """
  The app_mix context: users, their feed and posts. The tables and data come
  from the benchmark's own init script (app_user, post), so there is no
  migration for them here.
  """
  import Ecto.Query
  alias Notes.Repo
  alias Notes.Feed.{AppUser, Post}

  def get_user(id) do
    Repo.one(from u in AppUser, where: u.id == ^id, select: map(u, [:id, :name, :bio]))
  end

  def list_posts(user_id, limit) do
    Repo.all(
      from p in Post,
        where: p.user_id == ^user_id,
        order_by: [desc: p.created_at, desc: p.id],
        limit: ^limit,
        select: map(p, [:id, :title, :body, :created_at])
    )
  end

  def get_post(id), do: Repo.get(Post, id)

  def create_post(user_id, attrs) do
    %Post{user_id: user_id} |> Post.changeset(attrs) |> Repo.insert()
  end
end

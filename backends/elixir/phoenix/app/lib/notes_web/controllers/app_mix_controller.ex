defmodule NotesWeb.AppMixController do
  @moduledoc """
  app_mix: a logged-in user's feed, posts and new posts. The router's
  :app_auth pipeline has checked the token and assigned :user_id.
  """
  use NotesWeb, :controller
  alias Notes.Feed

  @max_id 9_223_372_036_854_775_807

  def feed(conn, params) do
    with {:ok, limit} <- feed_limit(params),
         %{} = user <- Feed.get_user(conn.assigns.user_id) do
      posts = Feed.list_posts(user.id, limit)
      json(conn, %{user: user, posts: posts, count: length(posts)})
    else
      :error -> conn |> put_status(:bad_request) |> json(%{detail: "limit must be an integer from 1 to 50"})
      nil -> conn |> put_status(:not_found) |> json(%{detail: "user not found"})
    end
  end

  def show(conn, %{"id" => id}) do
    with {id, ""} when id > 0 and id <= @max_id <- Integer.parse(id),
         %{} = post <- Feed.get_post(id) do
      json(conn, post)
    else
      _ -> conn |> put_status(:not_found) |> json(%{detail: "Not found"})
    end
  end

  def create(conn, params) do
    case Feed.create_post(conn.assigns.user_id, params) do
      {:ok, post} ->
        conn |> put_status(:created) |> json(post)

      {:error, changeset} ->
        conn
        |> put_status(:unprocessable_entity)
        |> json(%{errors: Ecto.Changeset.traverse_errors(changeset, &elem(&1, 0))})
    end
  end

  defp feed_limit(%{"limit" => value}) do
    case Integer.parse(value) do
      {n, ""} when n in 1..50 -> {:ok, n}
      _ -> :error
    end
  end

  defp feed_limit(_params), do: {:ok, 20}
end

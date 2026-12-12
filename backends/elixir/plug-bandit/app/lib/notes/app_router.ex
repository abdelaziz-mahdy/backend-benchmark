defmodule Notes.Token do
  @moduledoc """
  app_mix login tokens: HS256 JWTs checked with Joken (signature and exp). The
  benchmark's tokens carry no iss, aud, jti or nbf.
  """
  use Joken.Config

  @impl true
  def token_config, do: default_claims(skip: [:aud, :iss, :jti, :nbf, :iat])
end

defmodule Notes.AppRouter do
  @moduledoc """
  app_mix: a logged-in user's feed, posts and new posts, with hand-written SQL.
  The tables and data come from the benchmark's own init script (app_user,
  post). Notes.Router hands only /feed/ and /posts/ to this router, so only
  these routes run the :authenticate plug.
  """
  use Plug.Router

  plug(:authenticate)
  plug(:match)
  plug(:dispatch)

  @max_id 9_223_372_036_854_775_807

  get "/feed/" do
    conn = fetch_query_params(conn)
    user_id = conn.assigns.user_id

    with {:ok, limit} <- feed_limit(conn.query_params),
         %{rows: [[id, name, bio]]} <-
           Postgrex.query!(Notes.DB, "SELECT id, name, bio FROM app_user WHERE id = $1", [user_id],
             cache_statement: "app_user"
           ) do
      %{rows: rows} =
        Postgrex.query!(
          Notes.DB,
          "SELECT id, title, body, created_at FROM post WHERE user_id = $1 " <>
            "ORDER BY created_at DESC, id DESC LIMIT $2",
          [id, limit],
          cache_statement: "app_feed"
        )

      posts =
        Enum.map(rows, fn [id, title, body, created_at] ->
          %{id: id, title: title, body: body, created_at: created_at}
        end)

      json(conn, 200, %{user: %{id: id, name: name, bio: bio}, posts: posts, count: length(posts)})
    else
      :error -> json(conn, 400, %{detail: "limit must be an integer from 1 to 50"})
      %{rows: []} -> json(conn, 404, %{detail: "user not found"})
    end
  end

  get "/posts/:id" do
    with {id, ""} when id > 0 and id <= @max_id <- Integer.parse(id),
         %{rows: [row]} <-
           Postgrex.query!(
             Notes.DB,
             "SELECT id, user_id, title, body, created_at FROM post WHERE id = $1",
             [id],
             cache_statement: "app_post"
           ) do
      json(conn, 200, post(row))
    else
      _ -> json(conn, 404, %{detail: "Not found"})
    end
  end

  post "/posts/" do
    with %{"title" => title, "body" => body} when is_binary(title) and is_binary(body) <-
           conn.body_params,
         true <- String.length(title) in 1..200 and String.length(body) in 1..5000 do
      %{rows: [row]} =
        Postgrex.query!(
          Notes.DB,
          "INSERT INTO post (user_id, title, body) VALUES ($1, $2, $3) " <>
            "RETURNING id, user_id, title, body, created_at",
          [conn.assigns.user_id, title, body],
          cache_statement: "app_create"
        )

      json(conn, 201, post(row))
    else
      _ -> json(conn, 422, %{detail: "title (1-200 characters) and body (1-5000) are required strings"})
    end
  end

  match _ do
    json(conn, 404, %{detail: "Not found"})
  end

  # The login check: the bearer JWT's signature and exp, verified with Joken on
  # every request. The signer is built once at start (Notes.Application).
  defp authenticate(conn, _opts) do
    with ["Bearer " <> token] when token != "" <- get_req_header(conn, "authorization"),
         {:ok, %{"sub" => sub, "exp" => _}} <-
           Notes.Token.verify_and_validate(token, :persistent_term.get(:jwt_signer)),
         {user_id, ""} <- Integer.parse(sub) do
      assign(conn, :user_id, user_id)
    else
      _ ->
        conn
        |> put_resp_header("www-authenticate", "Bearer")
        |> json(401, %{detail: "invalid or missing token"})
        |> halt()
    end
  end

  defp feed_limit(%{"limit" => value}) do
    case Integer.parse(value) do
      {n, ""} when n in 1..50 -> {:ok, n}
      _ -> :error
    end
  end

  defp feed_limit(_params), do: {:ok, 20}

  defp post([id, user_id, title, body, created_at]) do
    %{id: id, user_id: user_id, title: title, body: body, created_at: created_at}
  end

  defp json(conn, status, body) do
    conn
    |> put_resp_content_type("application/json")
    |> send_resp(status, Jason.encode_to_iodata!(body))
  end
end

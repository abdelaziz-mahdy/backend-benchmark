defmodule Notes.Router do
  @moduledoc false
  use Plug.Router

  plug(:match)
  plug(Plug.Parsers, parsers: [:json], pass: ["*/*"], json_decoder: Jason)
  plug(:dispatch)

  @max_int 2_147_483_647

  get "/health" do
    case Postgrex.query(Notes.DB, "SELECT 1 FROM notes LIMIT 1", [], cache_statement: "health") do
      {:ok, _} -> json(conn, 200, %{status: "ok"})
      {:error, _} -> json(conn, 503, %{status: "unavailable"})
    end
  end

  get "/no_db_endpoint/" do
    json(conn, 200, %{message: "Hello, World!"})
  end

  post "/notes/" do
    with %{"title" => title, "content" => content} when is_binary(title) and is_binary(content) <-
           conn.body_params do
      %{rows: [[id, title, content]]} =
        Postgrex.query!(
          Notes.DB,
          "INSERT INTO notes (title, content) VALUES ($1, $2) RETURNING id, title, content",
          [title, content],
          cache_statement: "insert_note"
        )

      json(conn, 201, %{id: id, title: title, content: content})
    else
      _ -> json(conn, 422, %{detail: "title and content are required strings"})
    end
  end

  get "/notes/" do
    conn = fetch_query_params(conn)
    limit = int_param(conn.query_params["limit"], 20) |> min(1000)
    offset = int_param(conn.query_params["offset"], 0)

    %{rows: rows} =
      Postgrex.query!(
        Notes.DB,
        "SELECT id, title, content FROM notes ORDER BY id LIMIT $1 OFFSET $2",
        [limit, offset],
        cache_statement: "list_notes"
      )

    json(
      conn,
      200,
      Enum.map(rows, fn [id, title, content] -> %{id: id, title: title, content: content} end)
    )
  end

  get "/notes/:id" do
    with {id, ""} when id > 0 and id <= @max_int <- Integer.parse(id),
         %{rows: [[id, title, content]]} <-
           Postgrex.query!(
             Notes.DB,
             "SELECT id, title, content FROM notes WHERE id = $1",
             [id],
             cache_statement: "get_note"
           ) do
      json(conn, 200, %{id: id, title: title, content: content})
    else
      _ -> json(conn, 404, %{detail: "Not found"})
    end
  end

  # app_mix: only these paths go through Notes.AppRouter and its JWT check.
  @app_router Notes.AppRouter.init([])
  match "/feed/*_rest", do: Notes.AppRouter.call(conn, @app_router)
  match "/posts/*_rest", do: Notes.AppRouter.call(conn, @app_router)

  match _ do
    json(conn, 404, %{detail: "Not found"})
  end

  defp int_param(nil, default), do: default

  defp int_param(value, default) do
    case Integer.parse(value) do
      {n, ""} when n >= 0 -> n
      _ -> default
    end
  end

  defp json(conn, status, body) do
    conn
    |> put_resp_content_type("application/json")
    |> send_resp(status, Jason.encode_to_iodata!(body))
  end
end

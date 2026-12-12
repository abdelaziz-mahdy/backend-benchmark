defmodule NotesWeb.Plugs.Authenticate do
  @moduledoc """
  The app_mix login check: verifies the bearer JWT (signature and exp) with
  Joken on every request and assigns the user id. Only the router's
  :app_auth pipeline runs it.
  """
  import Plug.Conn
  import Phoenix.Controller, only: [json: 2]

  def init(opts), do: opts

  def call(conn, _opts) do
    with ["Bearer " <> token] when token != "" <- get_req_header(conn, "authorization"),
         {:ok, %{"sub" => sub, "exp" => _}} <- NotesWeb.Token.verify_and_validate(token),
         {user_id, ""} <- Integer.parse(sub) do
      assign(conn, :user_id, user_id)
    else
      _ ->
        conn
        |> put_resp_header("www-authenticate", "Bearer")
        |> put_status(:unauthorized)
        |> json(%{detail: "invalid or missing token"})
        |> halt()
    end
  end
end

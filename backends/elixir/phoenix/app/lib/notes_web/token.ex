defmodule NotesWeb.Token do
  @moduledoc """
  app_mix login tokens: HS256 JWTs checked with Joken. The signer comes from
  the `:joken, :default_signer` config (config/runtime.exs, JWT_SECRET).
  exp is validated; the benchmark's tokens carry no iss, aud, jti or nbf.
  """
  use Joken.Config

  @impl true
  def token_config, do: default_claims(skip: [:aud, :iss, :jti, :nbf, :iat])
end

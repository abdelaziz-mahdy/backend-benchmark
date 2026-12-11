defmodule NotesWeb.Router do
  use NotesWeb, :router

  pipeline :api do
    plug :accepts, ["json"]
  end

  # Phoenix matches on path segments, so "/notes/" and "/notes" (and
  # "/no_db_endpoint/") hit the same route.
  scope "/", NotesWeb do
    pipe_through :api

    get "/health", HealthController, :show
    get "/no_db_endpoint", NoDbController, :show
    get "/notes", NoteController, :index
    post "/notes", NoteController, :create
    get "/notes/:id", NoteController, :show
  end
end

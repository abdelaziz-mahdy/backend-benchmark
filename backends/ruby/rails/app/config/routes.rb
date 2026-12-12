# frozen_string_literal: true

# Rails normalizes the request path, so "/notes/" and "/notes" both match.
Rails.application.routes.draw do
  get "health", to: "health#show"
  get "no_db_endpoint/", to: "health#no_db"

  get "notes/", to: "notes#index"
  post "notes/", to: "notes#create"
  get "notes/:id", to: "notes#show", constraints: { id: /\d+/ }

  # app_mix, behind a JWT check (AppMixController)
  get "feed/", to: "app_mix#feed"
  get "posts/:id", to: "app_mix#show", constraints: { id: /\d+/ }
  post "posts/", to: "app_mix#create"
end
